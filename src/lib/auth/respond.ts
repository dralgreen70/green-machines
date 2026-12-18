import { NextResponse } from "next/server";
import { serialize } from "cookie";
import { USER_COOKIE, USER_SESSION_DAYS } from "./account";
import { createSession } from "./session";
import { isMissingTable } from "./viewer";

export function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status });
}

/** Sign the user in on this response. */
export function withUserSession(response: NextResponse, userId: number): NextResponse {
  const maxAge = USER_SESSION_DAYS * 86_400;
  const token = createSession(`user-${userId}`, maxAge);
  if (!token) throw new Error("Sessions need SESSION_SECRET or ADMIN_PASSWORD.");
  response.headers.append(
    "Set-Cookie",
    serialize(USER_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge,
      path: "/",
    })
  );
  return response;
}

export function withoutUserSession(response: NextResponse): NextResponse {
  response.headers.append("Set-Cookie", serialize(USER_COOKIE, "", { path: "/", maxAge: 0 }));
  return response;
}

/** Run a handler; a database without the account tables gets a friendly answer, not a 500. */
export async function accountRoute(handler: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await handler();
  } catch (error) {
    if (isMissingTable(error)) return fail(503, "Accounts aren't switched on yet. Check back soon.");
    console.error("account route failed", error);
    return fail(500, "Something went wrong. Try again.");
  }
}

export const slow = () => new Promise((resolve) => setTimeout(resolve, 600));
