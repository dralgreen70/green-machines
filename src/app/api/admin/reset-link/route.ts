import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { normalizeEmail } from "@/lib/auth/account";
import { createResetToken, RESET_HOURS } from "@/lib/auth/reset";
import { accountRoute, fail } from "@/lib/auth/respond";
import { ADMIN_COOKIE, verifySession } from "@/lib/auth/session";
import { shareOrigin } from "@/lib/site";

/** Admin only: make a one-time link a parent can use to choose a new password. { email } */
export async function POST(request: NextRequest) {
  if (!verifySession(request.cookies.get(ADMIN_COOKIE)?.value, "admin")) return fail(401, "Sign in as admin first.");
  return accountRoute(async () => {
    const body = (await request.json().catch(() => ({}))) as { email?: unknown };
    const email = normalizeEmail(body.email);
    if (!email) return fail(400, "Enter the parent's email address.");
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true, passwordHash: true } });
    if (!user) return fail(404, "No parent account uses that email.");
    const token = createResetToken(user);
    if (!token) return fail(500, "Set SESSION_SECRET or ADMIN_PASSWORD first.");
    // After #, so the token never reaches server logs or other sites.
    return NextResponse.json(
      { email, hours: RESET_HOURS, url: `${shareOrigin(request.nextUrl.origin)}/reset#${token}` },
      { headers: { "Cache-Control": "no-store" } }
    );
  });
}
