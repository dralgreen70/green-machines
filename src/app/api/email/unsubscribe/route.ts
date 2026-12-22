import { NextRequest, NextResponse } from "next/server";
import { accountRoute, fail } from "@/lib/auth/respond";
import { hasCode } from "@/lib/auth/viewer";
import { setPbEmails } from "@/lib/pb/preferences";
import { unsubscribeUser } from "@/lib/pb/unsubscribe";

/**
 * Turn PB emails off with the signed link from an email, no sign-in needed.
 * Mail apps post here from their own Unsubscribe button. `?on=1` undoes it.
 */
export async function POST(request: NextRequest) {
  return accountRoute(async () => {
    const userId = unsubscribeUser(request.nextUrl.searchParams.get("t"));
    if (userId == null) return fail(400, "This link isn't right. You can turn emails off from My swimmers.");
    try {
      await setPbEmails(userId, request.nextUrl.searchParams.get("on") === "1");
    } catch (error) {
      // The account is gone, so there's nothing left to email.
      if (!hasCode(error, "P2003")) throw error;
    }
    return NextResponse.json({ ok: true });
  });
}
