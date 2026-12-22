import { meetsFor, type RecapSwim, type RecapTime } from "../recap/recap";

/** Older swims are history being filled in, not news. */
export const FRESH_DAYS = 30;

/**
 * Of the swims just added, the ones that are the swimmer's best ever and beat
 * an earlier best. A first swim of an event isn't a new best, a prelim beaten
 * in the final doesn't count, and neither does anything older than a month.
 */
export function newBests(times: RecapTime[], addedIds: number[], now = new Date()): RecapSwim[] {
  const added = new Set(addedIds);
  const oldest = now.getTime() - FRESH_DAYS * 86_400_000;
  const best = new Map<string, RecapSwim>();
  for (const swim of meetsFor(times).flatMap((meet) => meet.swims)) {
    const { time } = swim;
    if (!swim.isBest || !added.has(time.id) || Date.parse(time.date) < oldest) continue;
    const key = `${time.eventName}|${time.course}`;
    const fastest = Math.min(...times.filter((t) => t.eventName === time.eventName && t.course === time.course).map((t) => t.timeInSeconds));
    if (time.timeInSeconds > fastest + 0.001) continue;
    if (!best.has(key)) best.set(key, swim);
  }
  return [...best.values()];
}

export const hundredths = (seconds: number) => Math.round(seconds * 100);
