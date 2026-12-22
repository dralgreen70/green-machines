import { prisma } from "@/lib/prisma";
import { safeDisplayName } from "@/lib/race/privacy";
import { hasCode, inScope, isMissingTable, swimmerScope, type Viewer } from "./viewer";

/** Stored in Swimmer.visibility when a manager hides a profile. */
export const HIDDEN = "hidden";

/** Swimmers whose managers have hidden them. Older databases have no such setting. */
export async function hiddenSwimmers(): Promise<Set<number>> {
  try {
    const rows = await prisma.swimmer.findMany({ where: { visibility: HIDDEN }, select: { id: true } });
    return new Set(rows.map((r) => r.id));
  } catch (error) {
    if (hasCode(error, "P2022")) return new Set();
    throw error;
  }
}

/** Can this visitor open the profile? Anyone signed in can, unless it's hidden. */
export async function canOpenProfile(viewer: Viewer, swimmerId: number): Promise<boolean> {
  if (!viewer.user && !viewer.legacyAll) return false;
  return inScope(await swimmerScope(viewer), swimmerId) || !(await hiddenSwimmers()).has(swimmerId);
}

/** Swimmers this account follows, or null when the Favorite table isn't there yet. */
export async function favoriteIds(userId: number): Promise<number[] | null> {
  try {
    const rows = await prisma.favorite.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      select: { swimmerId: true },
    });
    return rows.map((r) => r.swimmerId);
  } catch (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
}

/** What anyone signed in sees about a swimmer in a list. */
export interface SwimmerCard {
  id: number;
  displayName: string;
  times: number;
  lastMeet: { name: string; date: string } | null;
  hasManager: boolean;
}

/** Cards for these swimmers, in the order given. */
export async function swimmerCards(ids: number[]): Promise<SwimmerCard[]> {
  if (!ids.length) return [];
  const rows = await prisma.swimmer.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      _count: { select: { times: true, guardians: true } },
      times: { orderBy: { date: "desc" }, take: 1, select: { meetName: true, date: true } },
    },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const s = byId.get(id);
    if (!s) return [];
    const last = s.times[0];
    return [
      {
        id,
        displayName: safeDisplayName(s.firstName, s.lastName),
        times: s._count.times,
        lastMeet: last ? { name: last.meetName, date: last.date.toISOString() } : null,
        hasManager: s._count.guardians > 0,
      },
    ];
  });
}
