import { NextRequest, NextResponse } from "next/server";
import { serialize } from "cookie";
import { canUpload, codeMatches, createSession, UPLOAD_COOKIE } from "@/lib/auth/session";

const THIRTY_DAYS = 60 * 60 * 24 * 30;

/** Whether this browser can upload. */
export async function GET(request: NextRequest) {
  return NextResponse.json({ ok: canUpload(request.cookies) });
}

/** Trade the family upload code (or the admin password) for a 30-day session. */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const code = (body as { code?: unknown }).code;
  const uploadCode = process.env.UPLOAD_CODE;
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!uploadCode && !adminPassword) {
    return NextResponse.json({ error: "Uploads aren't set up yet." }, { status: 500 });
  }
  if (!codeMatches(code, uploadCode) && !codeMatches(code, adminPassword)) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    return NextResponse.json({ error: "That code didn't work." }, { status: 401 });
  }
  const token = createSession("upload", THIRTY_DAYS);
  if (!token) return NextResponse.json({ error: "Uploads aren't set up yet." }, { status: 500 });
  const response = NextResponse.json({ ok: true });
  response.headers.set(
    "Set-Cookie",
    serialize(UPLOAD_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: THIRTY_DAYS,
      path: "/",
    })
  );
  return response;
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  response.headers.set("Set-Cookie", serialize(UPLOAD_COOKIE, "", { maxAge: 0, path: "/" }));
  return response;
}
