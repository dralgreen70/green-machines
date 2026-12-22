import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { normalizeInviteCode } from "@/lib/auth/account";
import { accountRoute, fail, slow } from "@/lib/auth/respond";
import { getViewer } from "@/lib/auth/viewer";
import { safeDisplayName } from "@/lib/race/privacy";

/**
 * Who an invite is for, before accepting it: { code }. Works signed out, so the
 * link can say what it's about. Shows the public name only, and uses nothing up.
 */
export async function POST(request: NextRequest) {
  return accountRoute(async () => {
    const body = (await request.json().catch(() => ({}))) as { code?: unknown };
    const code = normalizeInviteCode(body.code);
    const invite = code
      ? await prisma.invite.findUnique({
          where: { code },
          select: {
            expiresAt: true,
            usedAt: true,
            swimmerId: true,
            swimmer: { select: { firstName: true, lastName: true, guardians: { select: { userId: true } } } },
          },
        })
      : null;
    const viewer = await getViewer(request.cookies);
    const already = viewer.user != null && invite?.swimmer.guardians.some((g) => g.userId === viewer.user!.id) === true;
    if (!invite || (!already && (invite.usedAt || invite.expiresAt < new Date()))) {
      await slow();
      return fail(404, "This invite has been used or has expired. Ask for a new one.");
    }
    return NextResponse.json(
      {
        displayName: safeDisplayName(invite.swimmer.firstName, invite.swimmer.lastName),
        swimmerId: invite.swimmerId,
        signedIn: viewer.user?.email ?? null,
        already,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  });
}
