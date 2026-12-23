import type { Course, Stroke } from "../race/types";
import { MOTIVATIONAL_TABLE } from "./motivational";

/** Which published table applies. USA Swimming prints these as "Girls" and "Boys". */
export type CutTable = "girls" | "boys";
export type AgeGroup = "10U" | "11-12" | "13-14" | "15-16" | "17-18";
export type CutLevel = "B" | "BB" | "A" | "AA" | "AAA" | "AAAA";

export const AGE_GROUPS: AgeGroup[] = ["10U", "11-12", "13-14", "15-16", "17-18"];
/** Slowest to fastest. */
export const CUT_LEVELS: CutLevel[] = ["B", "BB", "A", "AA", "AAA", "AAAA"];

export interface CutEvent {
  table: CutTable;
  ageGroup: AgeGroup;
  course: Course;
  distance: number;
  stroke: Stroke;
}

export interface NextCut {
  level: CutLevel;
  /** The standard, in seconds. */
  time: number;
  /** Seconds to drop to reach it. */
  gap: number;
  /** The best level already reached, if any. */
  has: CutLevel | null;
}

const STROKE_CODE: Record<Stroke, string> = { freestyle: "FR", backstroke: "BK", breaststroke: "BR", butterfly: "FL", im: "IM" };

function seconds(text: string): number {
  return Math.round(text.split(":").reduce((sum, part) => sum * 60 + Number(part), 0) * 100) / 100;
}

const rows: Map<string, number[]> = (() => {
  const map = new Map<string, number[]>();
  let section = "";
  for (const line of MOTIVATIONAL_TABLE.trim().split("\n")) {
    if (/^(SCY|SCM|LCM) /.test(line)) {
      section = line;
      continue;
    }
    const [left, boys] = line.split(" | ") as [string, string];
    const [distance, stroke, ...girls] = left.split(" ");
    map.set(`${section} girls ${distance} ${stroke}`, girls.map(seconds));
    map.set(`${section} boys ${distance} ${stroke}`, boys.split(" ").map(seconds));
  }
  return map;
})();

/** Every row, for checking the table itself. */
export function allStandards(): Array<{ key: string; times: number[] }> {
  return [...rows].map(([key, times]) => ({ key, times }));
}

/** The six standards for an event, slowest first, or null when none are published for it. */
export function standardsFor(event: CutEvent): Array<{ level: CutLevel; time: number }> | null {
  const times = rows.get(`${event.course} ${event.ageGroup} ${event.table} ${event.distance} ${STROKE_CODE[event.stroke]}`);
  return times ? times.map((time, i) => ({ level: CUT_LEVELS[i]!, time })) : null;
}

const CODE_STROKE = Object.fromEntries(Object.entries(STROKE_CODE).map(([stroke, code]) => [code, stroke])) as Record<string, Stroke>;
const STROKE_ORDER = ["FR", "BK", "BR", "FL", "IM"];

/** Every event with standards for a group and course, in meet-program order. */
export function eventsWithStandards(group: { table: CutTable; ageGroup: AgeGroup }, course: Course): CutEvent[] {
  const start = `${course} ${group.ageGroup} ${group.table} `;
  return [...rows.keys()]
    .filter((key) => key.startsWith(start))
    .map((key) => key.slice(start.length).split(" ") as [string, string])
    .sort(([d1, s1], [d2, s2]) => STROKE_ORDER.indexOf(s1) - STROKE_ORDER.indexOf(s2) || Number(d1) - Number(d2))
    .map(([distance, stroke]) => ({ ...group, course, distance: Number(distance), stroke: CODE_STROKE[stroke]! }));
}

/** Null over 18, when these standards stop. */
export function ageGroupFor(age: number): AgeGroup | null {
  if (!Number.isFinite(age) || age < 0 || age > 18) return null;
  if (age <= 10) return "10U";
  return AGE_GROUPS[Math.floor((age - 11) / 2) + 1]!;
}

/** Age on a date from a birth month. The day isn't known, so the birthday month counts as already older. */
export function ageOn(birth: { month: number; year: number }, date: string | Date): number {
  const on = typeof date === "string" ? new Date(`${date.slice(0, 10)}T12:00:00Z`) : date;
  return on.getUTCFullYear() - birth.year - (on.getUTCMonth() + 1 < birth.month ? 1 : 0);
}

/**
 * The next faster standard for a time. Matching a standard to the hundredth
 * makes it. Null when there are no standards for the event or the swimmer
 * is already past the fastest one.
 */
export function nextCut(event: CutEvent, timeInSeconds: number): NextCut | null {
  const cuts = standardsFor(event);
  if (!cuts || !(timeInSeconds > 0)) return null;
  const time = Math.round(timeInSeconds * 100) / 100;
  const next = cuts.findIndex((cut) => time > cut.time);
  if (next < 0) return null;
  const cut = cuts[next]!;
  return { ...cut, gap: Math.round((time - cut.time) * 100) / 100, has: next > 0 ? cuts[next - 1]!.level : null };
}

/** "0.42s to A Cut" */
export function cutCallout(cut: NextCut): string {
  return `${cut.gap.toFixed(2)}s to ${cut.level} Cut`;
}
