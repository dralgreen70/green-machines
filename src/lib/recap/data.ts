import { prisma } from "@/lib/prisma";
import { safeDisplayName } from "@/lib/race/privacy";
import { meetsFor, type MeetRecap, type RecapSwimmer, type RecapTime } from "./recap";

export interface SwimmerMeets {
  swimmer: RecapSwimmer;
  /** First name and last initial: the only name recap pages show. */
  displayName: string;
  meets: MeetRecap[];
}

/**
 * Load a swimmer's times and group them into meets. Only the first name and
 * last initial leave the server; the last name is cut to its initial so it
 * never reaches the page, the video, or a share link.
 */
export async function loadSwimmerMeets(swimmerId: number): Promise<SwimmerMeets | null> {
  if (!Number.isInteger(swimmerId) || swimmerId <= 0) return null;
  const swimmer = await prisma.swimmer.findUnique({
    where: { id: swimmerId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      times: {
        select: {
          id: true,
          eventName: true,
          timeInSeconds: true,
          date: true,
          meetName: true,
          course: true,
          splits: {
            select: { distance: true, splitTime: true, cumulativeSplitTime: true },
            orderBy: { distance: "asc" },
          },
        },
      },
    },
  });
  if (!swimmer) return null;
  const times: RecapTime[] = swimmer.times.map((t) => ({ ...t, date: t.date.toISOString() }));
  const safe: RecapSwimmer = {
    id: swimmer.id,
    firstName: swimmer.firstName,
    lastName: swimmer.lastName.trim().slice(0, 1),
  };
  return {
    swimmer: safe,
    displayName: safeDisplayName(swimmer.firstName, swimmer.lastName),
    meets: meetsFor(times),
  };
}

/** Meets for the given swimmers ("all" for every swimmer). */
export async function loadAllSwimmerMeets(scope: number[] | "all" = "all"): Promise<SwimmerMeets[]> {
  if (Array.isArray(scope) && scope.length === 0) return [];
  const swimmers = await prisma.swimmer.findMany({
    where: scope === "all" ? {} : { id: { in: scope } },
    select: { id: true },
    orderBy: { firstName: "asc" },
  });
  const all = await Promise.all(swimmers.map((s) => loadSwimmerMeets(s.id)));
  return all.filter((s): s is SwimmerMeets => s != null && s.meets.length > 0);
}
