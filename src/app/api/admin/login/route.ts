import { NextRequest, NextResponse } from "next/server";
import { serialize } from "cookie";
import { ADMIN_COOKIE, codeMatches, createSession } from "@/lib/auth/session";

export async function POST(request: NextRequest) {
  try {
    const { password } = await request.json();
    const adminPassword = process.env.ADMIN_PASSWORD;

    if (!adminPassword) {
      return NextResponse.json(
        { error: "Admin password not configured" },
        { status: 500 }
      );
    }

    if (!codeMatches(password, adminPassword)) {
      await new Promise((resolve) => setTimeout(resolve, 600));
      return NextResponse.json(
        { error: "Invalid password" },
        { status: 401 }
      );
    }

    const token = createSession("admin", 60 * 60 * 24);
    if (!token) {
      return NextResponse.json({ error: "Admin password not configured" }, { status: 500 });
    }
    const cookie = serialize(ADMIN_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24, // 24 hours
      path: "/",
    });

    const response = NextResponse.json({ success: true });
    response.headers.set("Set-Cookie", cookie);
    return response;
  } catch (error) {
    console.error("Login error:", error);
    return NextResponse.json(
      { error: "Login failed" },
      { status: 500 }
    );
  }
}
