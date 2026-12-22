import { after, NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseClaim } from "@/lib/auth/claims";
import { accountRoute, fail } from "@/lib/auth/respond";
import { getViewer } from "@/lib/auth/viewer";
import { approvedMessage } from "@/lib/email/messages";
import { emailUser } from "@/lib/email/send";
import { safeDisplayName } from "@/lib/race/privacy";
import { emailOrigin } from "@/lib/site";

/**
 * Answer a parent's request to join a swimmer: { requestId, approve }. The
 * swimmer's current parents can answer, and so can an admin. In a dispute an
 * admin can add { replace: true } to remove the current parents.
 */
export async function POST(request: NextRequest) {
  return accountRoute(async () => {
    const viewer = await getViewer(request.cookies);
    if (!viewer.user) return fail(401, "Sign in first.");
    const body = (await request.json().catch(() => ({}))) as { requestId?: unknown; approve?: unknown; replace?: unknown };
    const id = Number(body.requestId);
    if (!Number.isInteger(id) || typeof body.approve !== "boolean") return fail(400, "Pick a request.");
    const found = await prisma.swimmerRequest.findUnique({ where: { id }, select: { status: true } });
    const claim = found && parseClaim(found.status);
    if (!claim) return fail(404, "That request was already answered.");
    const mine = await prisma.guardian.findUnique({
      where: { userId_swimmerId: { userId: viewer.user.id, swimmerId: claim.swimmerId } },
      select: { userId: true },
    });
    if (!mine && !viewer.user.isAdmin) return fail(404, "That request was already answered.");
    const replace = body.approve && body.replace === true;
    if (replace && !viewer.user.isAdmin) return fail(403, "Only the LaneReel admin can do that.");
    const remove = prisma.swimmerRequest.deleteMany({ where: { id } });
    if (!body.approve) {
      await remove;
      return NextResponse.json({ ok: true });
    }
    const [user, swimmer] = await Promise.all([
      prisma.user.findUnique({ where: { id: claim.userId }, select: { id: true, email: true } }),
      prisma.swimmer.findUnique({ where: { id: claim.swimmerId }, select: { id: true, firstName: true, lastName: true } }),
    ]);
    if (!user || !swimmer) {
      await remove;
      return fail(404, "That account or swimmer no longer exists.");
    }
    await prisma.$transaction([
      ...(replace
        ? [
            prisma.guardian.deleteMany({ where: { swimmerId: claim.swimmerId, userId: { not: claim.userId } } }),
            prisma.invite.deleteMany({ where: { swimmerId: claim.swimmerId, usedAt: null } }),
          ]
        : []),
      prisma.guardian.upsert({ where: { userId_swimmerId: claim }, create: claim, update: {} }),
      remove,
    ]);
    const link = `${emailOrigin(request.nextUrl.origin)}/account`;
    after(() => emailUser(user, "approved", approvedMessage(safeDisplayName(swimmer.firstName, swimmer.lastName), link)));
    return NextResponse.json({ ok: true });
  });
}
