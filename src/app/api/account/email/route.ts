import { NextRequest, NextResponse } from "next/server";
import { accountRoute, fail } from "@/lib/auth/respond";
import { getViewer, isMissingTable } from "@/lib/auth/viewer";
import { setPbEmails } from "@/lib/pb/preferences";

/** Turn new-PB emails on or off for the signed-in account: { pbRecaps }. */
export async function PATCH(request: NextRequest) {
  return accountRoute(async () => {
    const viewer = await getViewer(request.cookies);
    if (!viewer.user) return fail(401, "Sign in first.");
    const body = (await request.json().catch(() => ({}))) as { pbRecaps?: unknown };
    if (typeof body.pbRecaps !== "boolean") return fail(400, "Say on or off.");
    try {
      await setPbEmails(viewer.user.id, body.pbRecaps);
    } catch (error) {
      if (isMissingTable(error)) return fail(503, "Email settings aren't switched on yet. Check back soon.");
      throw error;
    }
    return NextResponse.json({ ok: true });
  });
}
