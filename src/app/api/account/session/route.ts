import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { normalizeEmail } from "@/lib/auth/account";
import { verifyPassword } from "@/lib/auth/password";
import { accountRoute, fail, slow, withoutUserSession, withUserSession } from "@/lib/auth/respond";

/** Sign in: { email, password }. */
export async function POST(request: NextRequest) {
  return accountRoute(async () => {
    const body = (await request.json().catch(() => ({}))) as { email?: unknown; password?: unknown };
    const email = normalizeEmail(body.email);
    const password = typeof body.password === "string" ? body.password : "";
    const user = email
      ? await prisma.user.findUnique({ where: { email }, select: { id: true, passwordHash: true } })
      : null;
    if (!user || !password || !(await verifyPassword(password, user.passwordHash))) {
      await slow();
      return fail(401, "That email and password don't match.");
    }
    return withUserSession(NextResponse.json({ ok: true }), user.id);
  });
}

/** Sign out. */
export async function DELETE() {
  return withoutUserSession(NextResponse.json({ ok: true }));
}
