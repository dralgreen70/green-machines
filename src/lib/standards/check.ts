import type { Course } from "../race/types";
import {
  ageGroupFor,
  ageOn,
  eventsWithStandards,
  nextCut,
  standardsFor,
  type AgeGroup,
  type CutEvent,
  type CutLevel,
  type CutTable,
  type NextCut,
} from "./index";

export interface CutGroup {
  table: CutTable;
  ageGroup: AgeGroup;
}

export interface CheckRow {
  event: CutEvent;
  /** Best time, or null for an event not swum yet. */
  time: number | null;
  has: CutLevel | null;
  next: NextCut | null;
  /** The slowest standard, to aim a first swim at. */
  first: number;
}

export interface BestTime {
  course: Course;
  distance: number | null;
  stroke: CutEvent["stroke"];
  time: number;
}

/** Every event in one course: the level a swimmer has and what's next. */
export function cutCheck(bests: BestTime[], group: CutGroup, course: Course): CheckRow[] {
  return eventsWithStandards(group, course).map((event) => {
    const mine = bests.filter((b) => b.course === course && b.distance === event.distance && b.stroke === event.stroke).map((b) => b.time);
    const time = mine.length ? Math.min(...mine) : null;
    const cuts = standardsFor(event)!;
    const next = time == null ? null : nextCut(event, time);
    const made = time == null ? [] : cuts.filter((cut) => Math.round(time * 100) <= Math.round(cut.time * 100));
    return { event, time, has: made[made.length - 1]?.level ?? null, next, first: cuts[0]!.time };
  });
}

/** The cuts within easiest reach: the smallest share of the time to drop, so a long race isn't always last. */
export function closest(rows: CheckRow[], count = 3): CheckRow[] {
  return rows
    .filter((row) => row.next && row.time)
    .sort((a, b) => a.next!.gap / a.time! - b.next!.gap / b.time!)
    .slice(0, count);
}

export interface AgeUp {
  /** Null when the swimmer turns 19 and these standards stop. */
  ageGroup: AgeGroup | null;
  month: number;
  year: number;
}

/** The next birthday that changes age group. Meets go by age on the first day. */
export function nextAgeUp(birth: { month: number; year: number }, now: string | Date = new Date()): AgeUp | null {
  const age = ageOn(birth, now);
  const turning = [11, 13, 15, 17, 19].find((a) => a > age);
  return turning ? { ageGroup: ageGroupFor(turning), month: birth.month, year: birth.year + turning } : null;
}
