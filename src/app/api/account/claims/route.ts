import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseClaim } from "@/lib/auth/claims";
import { accountRoute, fail } from "@/lib/auth/respond";
import { getViewer } from "@/lib/auth/viewer";

/** Admin only: answer a parent's request for a swimmer: { requestId, approve }. */
export async function POST(request: NextRequest) {
  return accountRoute(async () => {
    const viewer = await getViewer(request.cookies);
    if (!viewer.user) return fail(401, "Sign in first.");
    if (!viewer.user.isAdmin) return fail(403, "Only the LaneReel admin can do that.");
    const body = (await request.json().catch(() => ({}))) as { requestId?: unknown; approve?: unknown };
    const id = Number(body.requestId);
    if (!Number.isInteger(id) || typeof body.approve !== "boolean") return fail(400, "Pick a request.");
    const found = await prisma.swimmerRequest.findUnique({ where: { id }, select: { status: true } });
    const claim = found && parseClaim(found.status);
    if (!claim) return fail(404, "That request was already answered.");
    const remove = prisma.swimmerRequest.deleteMany({ where: { id } });
    if (!body.approve) {
      await remove;
      return NextResponse.json({ ok: true });
    }
    const [user, swimmer] = await Promise.all([
      prisma.user.findUnique({ where: { id: claim.userId }, select: { id: true } }),
      prisma.swimmer.findUnique({ where: { id: claim.swimmerId }, select: { id: true } }),
    ]);
    if (!user || !swimmer) {
      await remove;
      return fail(404, "That account or swimmer no longer exists.");
    }
    await prisma.$transaction([
      prisma.guardian.upsert({ where: { userId_swimmerId: claim }, create: claim, update: {} }),
      remove,
    ]);
    return NextResponse.json({ ok: true });
  });
}
