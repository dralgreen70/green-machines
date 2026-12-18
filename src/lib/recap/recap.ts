import {
  lengthsFor,
  normalizeCourse,
  parseEventDescription,
  strokeFromText,
  strokeLabel,
} from "@/lib/race/events";
import { emptyLane } from "@/lib/race/lanes";
import type { Course, GhostSpec, RaceModel, Split, Stroke } from "@/lib/race/types";

/** One stored swim, as the database returns it (dates as ISO strings). */
export interface RecapTime {
  id: number;
  eventName: string;
  timeInSeconds: number;
  date: string;
  meetName: string;
  course: string;
  splits: Split[];
}

export interface RecapSwimmer {
  id: number;
  firstName: string;
  lastName: string;
}

export interface RecapSwim {
  time: RecapTime;
  /** Fastest earlier swim of the same event and course, from before this meet. */
  previousBest: RecapTime | null;
  /** Seconds faster than the previous best (negative when slower). */
  drop: number | null;
  isBest: boolean;
  /** No earlier swim of this event to compare with. */
  firstSwim: boolean;
}

export interface MeetRecap {
  slug: string;
  meetName: string;
  startDate: string;
  endDate: string;
  swims: RecapSwim[];
  bests: number;
  /** Total seconds dropped across new best times. */
  totalDrop: number;
}

/** Days between swims with the same meet name that still count as one meet. */
const SAME_MEET_DAYS = 5;

function day(iso: string): string {
  return iso.slice(0, 10);
}

function daysBetween(a: string, b: string): number {
  return Math.abs(Date.parse(day(a)) - Date.parse(day(b))) / 86_400_000;
}

export function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "meet"
  );
}

/** "March 7–9, 2026" */
export function meetDates(startDate: string, endDate: string): string {
  const fmt = (iso: string, opts: Intl.DateTimeFormatOptions) =>
    new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
  if (startDate === endDate) return fmt(startDate, { month: "long", day: "numeric", year: "numeric" });
  const sameMonth = startDate.slice(0, 7) === endDate.slice(0, 7);
  return sameMonth
    ? `${fmt(startDate, { month: "long", day: "numeric" })}–${Number(endDate.slice(8, 10))}, ${endDate.slice(0, 4)}`
    : `${fmt(startDate, { month: "short", day: "numeric" })} – ${fmt(endDate, { month: "short", day: "numeric", year: "numeric" })}`;
}

export function meetSlug(meetName: string, startDate: string): string {
  return `${day(startDate)}-${slugify(meetName)}`;
}

/** Order events the way a meet program does: by stroke, then distance. */
const STROKE_ORDER: Stroke[] = ["freestyle", "backstroke", "breaststroke", "butterfly", "im"];

function eventSortKey(eventName: string): [number, number] {
  const parsed = parseEventDescription(eventName);
  const stroke = parsed.stroke ?? strokeFromText(eventName) ?? "freestyle";
  return [STROKE_ORDER.indexOf(stroke), parsed.distance ?? 0];
}

/**
 * Group a swimmer's times into meets (newest first) and compare every swim
 * with the swimmer's best from before that meet.
 */
export function meetsFor(times: RecapTime[]): MeetRecap[] {
  const sorted = [...times].sort((a, b) => a.date.localeCompare(b.date));
  const groups: RecapTime[][] = [];
  for (const time of sorted) {
    const group = groups.find(
      (g) => g[0]!.meetName === time.meetName && daysBetween(g[g.length - 1]!.date, time.date) <= SAME_MEET_DAYS
    );
    if (group) group.push(time);
    else groups.push([time]);
  }

  const meets = groups.map((group): MeetRecap => {
    const startDate = day(group[0]!.date);
    const endDate = day(group[group.length - 1]!.date);
    const swims = group
      .map((time): RecapSwim => {
        const earlier = sorted.filter(
          (t) =>
            t.eventName === time.eventName &&
            t.course === time.course &&
            day(t.date) < startDate
        );
        const previousBest = earlier.reduce<RecapTime | null>(
          (best, t) => (!best || t.timeInSeconds < best.timeInSeconds ? t : best),
          null
        );
        const drop = previousBest ? round2(previousBest.timeInSeconds - time.timeInSeconds) : null;
        return {
          time,
          previousBest,
          drop,
          isBest: drop != null && drop > 0,
          firstSwim: previousBest == null,
        };
      })
      .sort((a, b) => {
        const [sa, da] = eventSortKey(a.time.eventName);
        const [sb, db] = eventSortKey(b.time.eventName);
        return sa - sb || da - db || a.time.date.localeCompare(b.time.date);
      });
    const bests = swims.filter((s) => s.isBest);
    return {
      slug: meetSlug(group[0]!.meetName, startDate),
      meetName: group[0]!.meetName,
      startDate,
      endDate,
      swims,
      bests: bests.length,
      totalDrop: round2(bests.reduce((sum, s) => sum + (s.drop ?? 0), 0)),
    };
  });

  return meets.sort((a, b) => b.startDate.localeCompare(a.startDate));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export interface EventInfo {
  distance: number | null;
  stroke: Stroke;
  course: Course;
  lengths: number;
  /** "100 Yard Freestyle" */
  title: string;
}

export function eventInfo(time: RecapTime): EventInfo {
  const parsed = parseEventDescription(time.eventName);
  const course = normalizeCourse(time.course, parsed.course ?? "SCY");
  const stroke = parsed.stroke ?? strokeFromText(time.eventName) ?? "freestyle";
  const distance = parsed.distance;
  const unit = course === "SCY" ? "Yard" : "Meter";
  return {
    distance,
    stroke,
    course,
    lengths: distance ? lengthsFor(distance, course) : 1,
    title: `${distance ? `${distance} ${unit} ` : ""}${strokeLabel(stroke)}`,
  };
}

function monthYear(iso: string): string {
  const d = new Date(`${day(iso)}T12:00:00Z`);
  return d.toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" }).replace(" ", " '");
}

export const RECAP_LANE = 3;
export const RECAP_COLOR = "#22c55e";

/**
 * A one-swimmer race: the swim in lane 4, racing a ghost of the previous
 * best in the same lane.
 */
export function raceModelFor(
  swimmer: RecapSwimmer,
  swim: RecapSwim,
  watermark: RaceModel["watermark"] = { enabled: true, text: "The Green Machines" }
): RaceModel {
  const info = eventInfo(swim.time);
  const lanes = Array.from({ length: 10 }, (_, index) => emptyLane(index, info.course));
  lanes[RECAP_LANE] = {
    ...lanes[RECAP_LANE]!,
    swimmerId: swimmer.id,
    query: swimmer.firstName,
    firstName: swimmer.firstName,
    lastName: swimmer.lastName,
    eventName: swim.time.eventName,
    course: info.course,
    stroke: info.stroke,
    timeId: swim.time.id,
    timeInSeconds: swim.time.timeInSeconds,
    lengths: info.lengths,
    splits: swim.time.splits,
    splitsText: swim.time.splits.map((s) => s.splitTime.toFixed(2)).join(", "),
    color: RECAP_COLOR,
    meetName: swim.time.meetName,
    date: day(swim.time.date),
  };
  const ghosts: GhostSpec[] = swim.previousBest
    ? [
        {
          id: `best-${swim.previousBest.id}`,
          mode: "past-self",
          label: `Best (${monthYear(swim.previousBest.date)})`,
          timeInSeconds: swim.previousBest.timeInSeconds,
          splits: swim.previousBest.splits,
          lengths: info.lengths,
          stroke: info.stroke,
          course: info.course,
          laneIndex: RECAP_LANE,
          color: "#e2e8f0",
          meetName: swim.previousBest.meetName,
          date: day(swim.previousBest.date),
        },
      ]
    : [];
  return {
    heatName: info.title,
    course: info.course,
    lanes,
    ghosts,
    revealFullNames: false,
    watermark,
  };
}

/** Swims for the highlight reel: new bests (biggest drop first), then the rest. */
export function reelSwims(meet: MeetRecap, max = 4): RecapSwim[] {
  const bests = meet.swims.filter((s) => s.isBest).sort((a, b) => (b.drop ?? 0) - (a.drop ?? 0));
  const rest = meet.swims.filter((s) => !s.isBest);
  return [...bests, ...rest].slice(0, max);
}
