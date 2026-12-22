import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hiddenSwimmers, swimmerCards } from "@/lib/auth/profiles";
import { accountRoute, fail } from "@/lib/auth/respond";
import { searchMatches } from "@/lib/auth/search";
import { getViewer, inScope, swimmerScope } from "@/lib/auth/viewer";

const LIMIT = 20;

/** Find swimmers to follow: { q }. POST, so the names people type stay out of URLs and logs. */
export async function POST(request: NextRequest) {
  return accountRoute(async () => {
    const viewer = await getViewer(request.cookies);
    if (!viewer.user) return fail(401, "Sign in first.");
    const body = (await request.json().catch(() => ({}))) as { q?: unknown };
    const q = typeof body.q === "string" ? body.q.trim().slice(0, 100) : "";
    if (q.length < 2) return fail(400, "Type at least two letters of a first name.");
    const [roster, hidden, scope] = await Promise.all([
      prisma.swimmer.findMany({
        select: { id: true, firstName: true, lastName: true },
        orderBy: [{ firstName: "asc" }, { id: "asc" }],
      }),
      hiddenSwimmers(),
      swimmerScope(viewer),
    ]);
    const ids = roster
      .filter((s) => (!hidden.has(s.id) || inScope(scope, s.id)) && searchMatches(q, s))
      .map((s) => s.id);
    return NextResponse.json({ results: await swimmerCards(ids.slice(0, LIMIT)), more: ids.length > LIMIT });
  });
}
