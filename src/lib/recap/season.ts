import { seasonOf } from "../race/progression";
import { nextCut, standardsFor, type AgeGroup, type CutLevel, type CutTable } from "../standards";
import { eventInfo, slugify, type MeetRecap, type RecapSwim, type RecapTime } from "./recap";

const round2 = (n: number) => Math.round(n * 100) / 100;

/** "2026-27 season": swim seasons run September to August. */
export function seasonName(season: number): string {
  return `${season}-${String(season + 1).slice(2)} season`;
}

/** Seasons with swims, newest first. */
export function seasonsIn(meets: MeetRecap[]): number[] {
  return [...new Set(meets.map((m) => seasonOf(m.startDate)))].sort((a, b) => b - a);
}

export interface SeasonRecap {
  /**
   * The season in the shape of one big meet, so the recap page and the reel
   * can show it: each event once, its best swim of the season against the best
   * from before (or the season's first swim, for an event that was new).
   */
  recap: MeetRecap;
  meets: MeetRecap[];
  swims: number;
}

const fastest = (times: RecapTime[]) => times.reduce<RecapTime | null>((a, b) => (!a || b.timeInSeconds < a.timeInSeconds ? b : a), null);

export function seasonRecap(all: MeetRecap[], season: number): SeasonRecap | null {
  const meets = all.filter((m) => seasonOf(m.startDate) === season).sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (!meets.length) return null;
  const earlier = all.filter((m) => seasonOf(m.startDate) < season).flatMap((m) => m.swims.map((s) => s.time));
  const events = new Map<string, RecapTime[]>();
  for (const { time } of meets.flatMap((m) => m.swims)) {
    const key = `${time.eventName}|${time.course}`;
    events.set(key, [...(events.get(key) ?? []), time]);
  }
  const swims = [...events.values()].map((times): RecapSwim => {
    const time = fastest(times)!;
    const before = fastest(earlier.filter((t) => t.eventName === time.eventName && t.course === time.course));
    const opener = [...times].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)[0]!;
    const previousBest = before ?? (opener.id === time.id ? null : opener);
    const drop = previousBest ? round2(previousBest.timeInSeconds - time.timeInSeconds) : null;
    return { time, previousBest, drop, isBest: drop != null && drop > 0, firstSwim: previousBest == null };
  });
  // Biggest drops first: a season has too many events to read in program order.
  swims.sort((a, b) => (b.drop ?? -Infinity) - (a.drop ?? -Infinity) || eventInfo(a.time).title.localeCompare(eventInfo(b.time).title));
  const improved = swims.filter((s) => s.isBest);
  const name = seasonName(season);
  return {
    recap: {
      slug: slugify(name),
      meetName: name,
      startDate: meets[0]!.startDate,
      endDate: meets.reduce((end, m) => (m.endDate > end ? m.endDate : end), meets[0]!.endDate),
      swims,
      bests: improved.length,
      totalDrop: round2(improved.reduce((sum, s) => sum + (s.drop ?? 0), 0)),
    },
    meets: [...meets].reverse(),
    swims: meets.reduce((n, m) => n + m.swims.length, 0),
  };
}

export interface NewCut {
  title: string;
  level: CutLevel;
  time: number;
}

/** Cuts reached this season that the swimmer didn't have before, by one age group's table. */
export function newCuts(swims: RecapSwim[], group: { table: CutTable; ageGroup: AgeGroup }): NewCut[] {
  return swims.flatMap((swim) => {
    const info = eventInfo(swim.time);
    if (!info.distance || (!swim.isBest && !swim.firstSwim)) return [];
    const event = { ...group, course: info.course, distance: info.distance, stroke: info.stroke };
    if (!standardsFor(event)) return [];
    const level = (time: number): CutLevel | null => {
      const next = nextCut(event, time);
      return next ? next.has : "AAAA";
    };
    const now = level(swim.time.timeInSeconds);
    const before = swim.previousBest ? level(swim.previousBest.timeInSeconds) : null;
    return now && now !== before ? [{ title: info.title, level: now, time: swim.time.timeInSeconds }] : [];
  });
}
