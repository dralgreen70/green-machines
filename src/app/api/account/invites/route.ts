import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { INVITE_DAYS, makeInviteCode } from "@/lib/auth/account";
import { accountRoute, fail } from "@/lib/auth/respond";
import { getViewer } from "@/lib/auth/viewer";

/**
 * Make a one-time code another parent can use to join a swimmer: { swimmerId }.
 * Parents can invite to their own swimmers; admins also to swimmers with no parent yet.
 */
export async function POST(request: NextRequest) {
  return accountRoute(async () => {
    const viewer = await getViewer(request.cookies);
    if (!viewer.user) return fail(401, "Sign in first.");
    const body = (await request.json().catch(() => ({}))) as { swimmerId?: unknown };
    const swimmerId = Number(body.swimmerId);
    const mine = await prisma.guardian.findUnique({
      where: { userId_swimmerId: { userId: viewer.user.id, swimmerId } },
      select: { swimmerId: true },
    });
    const unclaimed =
      !mine && viewer.user.isAdmin && Number.isInteger(swimmerId)
        ? await prisma.swimmer.findFirst({ where: { id: swimmerId, guardians: { none: {} } }, select: { id: true } })
        : null;
    if (!mine && !unclaimed) return fail(403, "You can only invite people to swimmers you manage.");
    const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000);
    const invite = await prisma.invite.create({
      data: { code: makeInviteCode(), swimmerId, createdById: viewer.user.id, expiresAt },
      select: { code: true, expiresAt: true },
    });
    return NextResponse.json(invite);
  });
}
