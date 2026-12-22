import { NextRequest, NextResponse } from "next/server";
import { normalizeEmail } from "@/lib/auth/account";
import { accountRoute, fail } from "@/lib/auth/respond";
import { ADMIN_COOKIE, verifySession } from "@/lib/auth/session";
import { deliver, emailConfigured } from "@/lib/email/send";
import { pbMessage } from "@/lib/pb/message";
import { sampleLines } from "@/lib/pb/sample";
import { pbEmailsLive, pbQueueSize, sendPbRecaps } from "@/lib/pb/send";
import { emailOrigin } from "@/lib/site";

export const maxDuration = 60;

const isAdmin = (request: NextRequest) => verifySession(request.cookies.get(ADMIN_COOKIE)?.value, "admin");

function sample(request: NextRequest, many: boolean) {
  const origin = emailOrigin(request.nextUrl.origin);
  return pbMessage(sampleLines(origin, many), { settings: `${origin}/account#email`, unsubscribe: `${origin}/account#email` });
}

/**
 * Admin only. ?format=html or ?format=text shows the email with made-up
 * swimmers (&many=1 for several bests); otherwise, whether sending is on.
 */
export async function GET(request: NextRequest) {
  if (!isAdmin(request)) return fail(401, "Sign in as admin first.");
  const { searchParams } = request.nextUrl;
  const format = searchParams.get("format");
  if (format === "html" || format === "text") {
    const message = sample(request, searchParams.get("many") === "1");
    return new NextResponse(format === "html" ? message.html : `Subject: ${message.subject}\n\n${message.text}`, {
      headers: {
        "Content-Type": `text/${format === "html" ? "html" : "plain"}; charset=utf-8`,
        "Cache-Control": "private, no-store",
      },
    });
  }
  return accountRoute(async () =>
    NextResponse.json({
      configured: emailConfigured(),
      live: pbEmailsLive(),
      scheduled: Boolean(process.env.CRON_SECRET),
      queued: await pbQueueSize(),
      subject: sample(request, false).subject,
    })
  );
}

/** Admin only: { email, many? } sends the sample there; { sendQueued: true } sends what's waiting, if live. */
export async function POST(request: NextRequest) {
  if (!isAdmin(request)) return fail(401, "Sign in as admin first.");
  return accountRoute(async () => {
    const body = (await request.json().catch(() => ({}))) as { email?: unknown; many?: unknown; sendQueued?: unknown };
    if (body.sendQueued === true) {
      if (!pbEmailsLive()) return fail(409, "Live PB emails are off. Set PB_RECAP_EMAILS to on in Vercel, then redeploy.");
      return NextResponse.json(await sendPbRecaps(emailOrigin(request.nextUrl.origin)));
    }
    const email = normalizeEmail(body.email);
    if (!email) return fail(400, "Enter an email address.");
    const message = sample(request, body.many === true);
    const problem = await deliver(email, { ...message, subject: `[Test] ${message.subject}` });
    return problem ? fail(502, problem) : NextResponse.json({ ok: true });
  });
}
