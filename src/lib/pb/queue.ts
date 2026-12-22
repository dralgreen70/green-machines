import type { PrismaClient } from "@prisma/client";
import { newBests, hundredths } from "./detect";

const HIDDEN = "hidden";

/**
 * After a sync adds swims, note each new best for everyone who manages or
 * follows the swimmer. Only writes rows; the site sends the emails later. The
 * unique key drops anything already noted. Returns how many were new.
 *
 * Takes its own database client because the sync runs outside the site.
 */
export async function queuePbRecaps(db: PrismaClient, swimmerId: number, addedIds: number[], now = new Date()): Promise<number> {
  if (!addedIds.length) return 0;
  const swimmer = await db.swimmer.findUnique({
    where: { id: swimmerId },
    select: {
      visibility: true,
      guardians: { select: { userId: true } },
      favorites: { select: { userId: true } },
      times: {
        select: { id: true, eventName: true, timeInSeconds: true, date: true, meetName: true, course: true },
      },
    },
  });
  if (!swimmer) return 0;
  // A hidden profile is for its managers only.
  const readers = new Set([
    ...swimmer.guardians.map((g) => g.userId),
    ...(swimmer.visibility === HIDDEN ? [] : swimmer.favorites.map((f) => f.userId)),
  ]);
  if (!readers.size) return 0;
  const bests = newBests(
    swimmer.times.map((t) => ({ ...t, date: t.date.toISOString(), splits: [] })),
    addedIds,
    now
  );
  if (!bests.length) return 0;
  const { count } = await db.pbRecap.createMany({
    data: [...readers].flatMap((userId) =>
      bests.map(({ time }) => ({
        userId,
        swimmerId,
        swimTimeId: time.id,
        eventName: time.eventName,
        hundredths: hundredths(time.timeInSeconds),
      }))
    ),
    skipDuplicates: true,
  });
  return count;
}
