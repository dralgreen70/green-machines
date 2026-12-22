import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { normalizeInviteCode } from "@/lib/auth/account";
import { accountRoute, fail, slow } from "@/lib/auth/respond";
import { getViewer } from "@/lib/auth/viewer";

/** Join a swimmer with an invite code: { code }. Each code works once. */
export async function POST(request: NextRequest) {
  return accountRoute(async () => {
    const viewer = await getViewer(request.cookies);
    if (!viewer.user) return fail(401, "Sign in first.");
    const userId = viewer.user.id;
    const body = (await request.json().catch(() => ({}))) as { code?: unknown };
    const code = normalizeInviteCode(body.code);
    const invite = code
      ? await prisma.invite.findUnique({ where: { code }, select: { code: true, swimmerId: true, expiresAt: true, usedAt: true } })
      : null;
    if (!invite || invite.usedAt || invite.expiresAt < new Date()) {
      await slow();
      return fail(404, "That code didn't work. It may have been used or expired; ask for a new one.");
    }
    const already = await prisma.guardian.findUnique({
      where: { userId_swimmerId: { userId, swimmerId: invite.swimmerId } },
      select: { userId: true },
    });
    // Opening your own invite shouldn't use it up.
    if (already) return fail(409, "You already manage that swimmer, so the invite is still good for someone else.");
    // Claim the code and add the parent together, so a code can't be used twice.
    const claimed = await prisma.$transaction(async (tx) => {
      const used = await tx.invite.updateMany({
        where: { code: invite.code, usedAt: null },
        data: { usedAt: new Date(), usedById: userId },
      });
      if (used.count !== 1) return false;
      await tx.guardian.upsert({
        where: { userId_swimmerId: { userId, swimmerId: invite.swimmerId } },
        create: { userId, swimmerId: invite.swimmerId },
        update: {},
      });
      return true;
    });
    if (!claimed) return fail(404, "That code was just used. Ask for a new one.");
    return NextResponse.json({ ok: true, swimmerId: invite.swimmerId });
  });
}
