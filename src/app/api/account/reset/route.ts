import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { passwordProblem } from "@/lib/auth/account";
import { hashPassword } from "@/lib/auth/password";
import { resetTokenUser, verifyResetToken } from "@/lib/auth/reset";
import { accountRoute, fail, slow, withUserSession } from "@/lib/auth/respond";

const BAD_LINK = "This reset link has been used or has expired. Ask for a new one.";

/** Choose a new password with a reset link: { token, password }. Signs the parent in. */
export async function POST(request: NextRequest) {
  return accountRoute(async () => {
    const body = (await request.json().catch(() => ({}))) as { token?: unknown; password?: unknown };
    const id = resetTokenUser(body.token);
    const user = id == null ? null : await prisma.user.findUnique({ where: { id }, select: { id: true, passwordHash: true } });
    if (!user || !verifyResetToken(body.token as string, user)) {
      await slow();
      return fail(400, BAD_LINK);
    }
    const problem = passwordProblem(body.password);
    if (problem) return fail(400, problem);
    // Only if the password is still the one the link was made for: one use, even if clicked twice.
    const changed = await prisma.user.updateMany({
      where: { id: user.id, passwordHash: user.passwordHash },
      data: { passwordHash: await hashPassword(body.password as string) },
    });
    if (changed.count !== 1) return fail(400, BAD_LINK);
    return withUserSession(NextResponse.json({ ok: true }), user.id);
  });
}
