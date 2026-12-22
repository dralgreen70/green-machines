import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getViewer, inScope, swimmerScope } from "@/lib/auth/viewer";
import { cutGroup, cutProfiles } from "@/lib/auth/cuts";
import { hiddenSwimmers } from "@/lib/auth/profiles";
import { publicSwimmer } from "@/lib/race/privacy";

const baseSelect = {
  id: true,
  firstName: true,
  lastName: true,
  _count: { select: { times: true } },
} as const;

/**
 * The public roster: display names only. A signed-in parent also gets the
 * full names of the swimmers in their own family, and which cuts they chase. No birth dates or USA
 * Swimming IDs (older IDs spell out a birth date).
 */
export async function GET(request: NextRequest) {
  try {
    const scope = await swimmerScope(await getViewer(request.cookies));
    const cuts = await cutProfiles(scope);
    const familyCuts = (id: number) => {
      const profile = inScope(scope, id) ? cuts.get(id) : undefined;
      return profile ? { cuts: cutGroup(profile) } : {};
    };
    const present = <T extends { id: number; firstName: string; lastName: string; _count: { times: number } }>(
      swimmer: T
    ) => ({ ...publicSwimmer(swimmer, { family: inScope(scope, swimmer.id) }), _count: swimmer._count, ...familyCuts(swimmer.id) });
    const hidden = await hiddenSwimmers();
    const shown = (swimmer: { id: number }) => !hidden.has(swimmer.id) || inScope(scope, swimmer.id);
    const respond = (body: unknown) =>
      NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
    try {
      const swimmers = await prisma.swimmer.findMany({
        orderBy: { firstName: "asc" },
        select: { ...baseSelect, isMinor: true, visibility: true, dateOfBirth: true },
      });
      return respond(swimmers.filter(shown).map(present));
    } catch (error) {
      console.error("Swimmer privacy columns unavailable, using private defaults", error);
      const swimmers = await prisma.swimmer.findMany({ orderBy: { firstName: "asc" }, select: baseSelect });
      return respond(swimmers.filter(shown).map(present));
    }
  } catch (error) {
    console.error("Error fetching swimmers:", error);
    return NextResponse.json({ error: "Failed to fetch swimmers" }, { status: 500 });
  }
}
