import { after, NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { normalizeEmail } from "@/lib/auth/account";
import { createResetToken, EMAIL_RESET_MINUTES } from "@/lib/auth/reset";
import { accountRoute, fail } from "@/lib/auth/respond";
import { resetMessage } from "@/lib/email/messages";
import { emailReady, emailUser } from "@/lib/email/send";
import { emailOrigin } from "@/lib/site";

/**
 * Email a reset link: { email }. The answer is the same, and as fast, whether
 * or not the address has an account, so this can't be used to find out.
 */
export async function POST(request: NextRequest) {
  return accountRoute(async () => {
    const body = (await request.json().catch(() => ({}))) as { email?: unknown };
    const email = normalizeEmail(body.email);
    if (!email) return fail(400, "Enter your email address.");
    if (!(await emailReady())) return fail(503, "Reset emails aren't switched on yet. Ask whoever runs LaneReel for a reset link.");
    const origin = emailOrigin(request.nextUrl.origin);
    after(async () => {
      const user = await prisma.user.findUnique({ where: { email }, select: { id: true, email: true, passwordHash: true } });
      const token = user && createResetToken(user, Date.now(), EMAIL_RESET_MINUTES);
      if (user && token) await emailUser(user, "reset", resetMessage(`${origin}/reset#${token}`, EMAIL_RESET_MINUTES));
    });
    return NextResponse.json({ ok: true });
  });
}
