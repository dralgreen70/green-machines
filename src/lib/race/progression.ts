import { eventTitle, lengthsFor, normalizeCourse, parseEventDescription, strokeFromText, strokeLabel } from "./events";
import { LANE_COLORS, NUM_LANES, emptyLane } from "./lanes";
import type { Course, LaneEntry, Split } from "./types";

/** A swim to choose milestones from; the shape the times API returns. */
export interface PastSwim {
  id: number | string;
  eventName: string;
  timeInSeconds: number;
  date: string;
  meetName: string;
  course: string;
  splits?: Split[];
}

export interface Milestone<T extends PastSwim> {
  swim: T;
  /** "Oct 2024", or "Current PB" for the fastest. */
  label: string;
}

export const CURRENT_PB = "Current PB";
export const MAX_MILESTONES = 4;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Lane labels made here, and nothing else, so a race link can't smuggle a name in as one. */
export function isLaneLabel(text: unknown): text is string {
  return typeof text === "string" && /^(Current PB|New PB|Old PB|[A-Z][a-z]{2} (\d{1,2}, )?\d{4})$/.test(text);
}

function dateLabel(date: string, withDay: boolean): string {
  const [year, month, day] = date.slice(0, 10).split("-").map(Number) as [number, number, number];
  return `${MONTHS[month - 1] ?? "Jan"} ${withDay ? `${day}, ` : ""}${year}`;
}

/** Swim seasons run September to August; "2024" is the one starting in fall 2024. */
export function seasonOf(date: string): number {
  const [year, month] = date.slice(0, 7).split("-").map(Number) as [number, number];
  return month >= 9 ? year : year - 1;
}

/**
 * Up to four swims of one event that tell the story of a swimmer's progress,
 * oldest first, ending with the current best.
 *
 * Each time a swimmer broke their best counts as a milestone. When there are
 * more than fit, the first and the current best stay, and the ones between
 * are chosen to be spread out: one from another season before a second from
 * the same season, then the one that splits the biggest remaining drop.
 */
export function pickProgression<T extends PastSwim>(swims: T[], max = MAX_MILESTONES): Milestone<T>[] {
  // A prelim and a final on one day are one moment: keep the faster.
  const byDay = new Map<string, T>();
  for (const swim of swims) {
    if (!(swim.timeInSeconds > 0) || !/^\d{4}-\d{2}-\d{2}/.test(swim.date)) continue;
    const day = swim.date.slice(0, 10);
    const known = byDay.get(day);
    if (!known || swim.timeInSeconds < known.timeInSeconds) byDay.set(day, swim);
  }
  const bests: T[] = [];
  for (const [, swim] of [...byDay].sort(([a], [b]) => a.localeCompare(b))) {
    const last = bests[bests.length - 1];
    if (!last || swim.timeInSeconds < last.timeInSeconds - 0.001) bests.push(swim);
  }
  if (!bests.length || max < 1) return [];

  const current = bests.length - 1;
  const chosen = new Set<number>(max === 1 ? [current] : [0, current]);
  while (chosen.size < Math.min(max, bests.length)) {
    const seasons = new Set([...chosen].map((i) => seasonOf(bests[i]!.date)));
    let pick = -1;
    let score = -Infinity;
    bests.forEach((swim, i) => {
      if (chosen.has(i)) return;
      const t = swim.timeInSeconds;
      const nearest = Math.min(...[...chosen].map((k) => Math.abs(bests[k]!.timeInSeconds - t)));
      const value = nearest + (seasons.has(seasonOf(swim.date)) ? 0 : 1000);
      if (value > score + 1e-9) {
        score = value;
        pick = i;
      }
    });
    chosen.add(pick);
  }

  const picked = [...chosen].sort((a, b) => a - b).map((i) => bests[i]!);
  const months = picked.map((s) => dateLabel(s.date, false));
  return picked.map((swim, i) => ({
    swim,
    label: i === picked.length - 1 ? CURRENT_PB : dateLabel(swim.date, months.filter((m) => m === months[i]).length > 1),
  }));
}

/** Swims grouped by event and course, the events with the most to show first. */
export function progressionEvents<T extends PastSwim>(swims: T[]): Array<{ eventName: string; course: Course; milestones: Milestone<T>[] }> {
  const groups = new Map<string, T[]>();
  for (const swim of swims) {
    const course = normalizeCourse(swim.course, parseEventDescription(swim.eventName).course ?? "SCY");
    const key = `${swim.eventName}|${course}`;
    groups.set(key, [...(groups.get(key) ?? []), swim]);
  }
  return [...groups]
    .map(([key, list]) => {
      const [eventName, course] = key.split("|") as [string, Course];
      return { eventName, course, milestones: pickProgression(list) };
    })
    .filter((g) => g.milestones.length > 1)
    .sort((a, b) => b.milestones.length - a.milestones.length || a.eventName.localeCompare(b.eventName, "en", { numeric: true }));
}

export interface Heat {
  heatName: string;
  course: Course;
  lanes: LaneEntry[];
  /** The lane with the current best. */
  focus: number;
}

/** The new best in the lane beside the one it beat. */
export function newVersusOld(swimmer: Parameters<typeof pastSelfHeat>[0], fresh: PastSwim, old: PastSwim): Heat {
  return pastSelfHeat(swimmer, [
    { swim: old, label: "Old PB" },
    { swim: fresh, label: "New PB" },
  ])!;
}

const FIRST_LANE = 3;

/** One swimmer against their earlier selves, a lane each. Null with fewer than two milestones. */
export function pastSelfHeat(
  swimmer: Pick<LaneEntry, "swimmerId" | "firstName" | "lastName" | "isMinor" | "visibility"> & { displayName: string },
  milestones: Milestone<PastSwim>[]
): Heat | null {
  if (milestones.length < 2) return null;
  const last = milestones[milestones.length - 1]!.swim;
  const event = parseEventDescription(last.eventName);
  const course = normalizeCourse(last.course, event.course ?? "SCY");
  const stroke = event.stroke ?? strokeFromText(last.eventName) ?? "freestyle";
  const lengths = event.distance ? lengthsFor(event.distance, course) : 4;
  const lanes = Array.from({ length: NUM_LANES }, (_, i) => emptyLane(i, course));
  milestones.slice(-MAX_MILESTONES).forEach(({ swim, label }, i) => {
    const index = FIRST_LANE + i;
    lanes[index] = {
      ...lanes[index]!,
      swimmerId: swimmer.swimmerId,
      query: swimmer.displayName,
      firstName: swimmer.firstName,
      lastName: swimmer.lastName,
      isMinor: swimmer.isMinor,
      visibility: swimmer.visibility,
      label,
      eventName: swim.eventName,
      stroke,
      timeId: typeof swim.id === "number" ? swim.id : null,
      timeInSeconds: swim.timeInSeconds,
      lengths,
      splits: swim.splits ?? [],
      splitsText: (swim.splits ?? []).map((s) => s.splitTime.toFixed(2)).join(", "),
      color: LANE_COLORS[index]!,
      meetName: swim.meetName,
      date: swim.date.slice(0, 10),
    };
  });
  const unit = course === "SCY" ? "Yard" : "Meter";
  const title = event.distance ? `${event.distance} ${unit} ${strokeLabel(stroke)}` : eventTitle(null, stroke, course);
  return { heatName: `${swimmer.displayName}: ${title}`, course, lanes, focus: FIRST_LANE + Math.min(MAX_MILESTONES, milestones.length) - 1 };
}
