import { NextRequest, NextResponse } from "next/server";
import { normalizeEmail } from "@/lib/auth/account";
import { accountRoute, fail } from "@/lib/auth/respond";
import { ADMIN_COOKIE, verifySession } from "@/lib/auth/session";
import { testMessage } from "@/lib/email/messages";
import { deliver, emailConfigured, emailReady } from "@/lib/email/send";
import { emailOrigin } from "@/lib/site";

const isAdmin = (request: NextRequest) => verifySession(request.cookies.get(ADMIN_COOKIE)?.value, "admin");

/** Admin only: is email set up? */
export async function GET(request: NextRequest) {
  if (!isAdmin(request)) return fail(401, "Sign in as admin first.");
  return NextResponse.json({ configured: emailConfigured(), ready: await emailReady() });
}

/** Admin only: send a test, and pass on exactly what went wrong: { email }. */
export async function POST(request: NextRequest) {
  if (!isAdmin(request)) return fail(401, "Sign in as admin first.");
  return accountRoute(async () => {
    const body = (await request.json().catch(() => ({}))) as { email?: unknown };
    const email = normalizeEmail(body.email);
    if (!email) return fail(400, "Enter an email address.");
    const problem = await deliver(email, testMessage(emailOrigin(request.nextUrl.origin)));
    return problem ? fail(502, problem) : NextResponse.json({ ok: true });
  });
}
