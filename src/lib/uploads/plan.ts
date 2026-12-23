import { lengthsFor } from "../race/events";
import type { Course, ParsedSwim, Split, Stroke } from "../race/types";

/**
 * Parent uploads: turn a parsed results file into rows for our roster,
 * matched against the times we already have.
 *
 * Results files hold the whole meet. Only the swims of roster swimmers are
 * ever sent to the server; everyone else in the file stays in the browser.
 */

const STROKE_CODE: Record<Stroke, string> = {
  freestyle: "FR",
  backstroke: "BK",
  breaststroke: "BR",
  butterfly: "FL",
  im: "IM",
};

/** The event name the USA Swimming sync stores: "100 FR SCY". */
export function canonicalEventName(distance: number, stroke: Stroke, course: Course): string {
  return `${distance} ${STROKE_CODE[stroke]} ${course}`;
}

export interface RosterSwimmer {
  id: number;
  firstName: string;
  lastName: string;
}

export interface FileAthlete {
  key: string;
  firstName: string;
  lastName: string;
  swims: ParsedSwim[];
}

export function normalizeName(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
}

export function athletesIn(swims: ParsedSwim[]): FileAthlete[] {
  const byKey = new Map<string, FileAthlete>();
  for (const swim of swims) {
    const key = `${normalizeName(swim.lastName)}|${normalizeName(swim.firstName)}`;
    const athlete = byKey.get(key) ?? { key, firstName: swim.firstName, lastName: swim.lastName, swims: [] };
    athlete.swims.push(swim);
    byKey.set(key, athlete);
  }
  return [...byKey.values()].sort(
    (a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName)
  );
}

/**
 * Same last name, and the first names match or one is a short form of the
 * other ("Mady" and "Madyson"). An exact first name wins over a short form.
 */
export function nameScore(
  swimmer: Pick<RosterSwimmer, "firstName" | "lastName">,
  athlete: Pick<FileAthlete, "firstName" | "lastName">
): number {
  if (normalizeName(swimmer.lastName) !== normalizeName(athlete.lastName)) return 0;
  const a = normalizeName(swimmer.firstName);
  const b = normalizeName(athlete.firstName);
  if (!a || !b) return 0;
  if (a === b) return 2;
  if (Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a))) return 1;
  return 0;
}

/**
 * Roster swimmer id → the file athlete keys that are them. A file (or a zip
 * of several) can spell one swimmer more than one way ("Mady", "Madyson"),
 * so each athlete goes to the roster swimmer it matches best.
 */
export function matchRoster(roster: RosterSwimmer[], athletes: FileAthlete[]): Map<number, string[]> {
  const result = new Map<number, string[]>(roster.map((s) => [s.id, []]));
  for (const athlete of athletes) {
    let best: { id: number; score: number } | null = null;
    for (const swimmer of roster) {
      const score = nameScore(swimmer, athlete);
      if (score > (best?.score ?? 0)) best = { id: swimmer.id, score };
    }
    if (best) result.get(best.id)!.push(athlete.key);
  }
  return result;
}

/** One swim, as sent to the server. */
export interface UploadSwim {
  eventName: string;
  timeInSeconds: number;
  /** YYYY-MM-DD */
  date: string;
  meetName: string;
  course: Course;
  splits: Split[];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Fill in the meet name and date when the file leaves them out. */
export function toUploadSwim(
  swim: ParsedSwim,
  fallback: { meetName: string; date: string }
): UploadSwim | null {
  if (swim.distance == null || !(swim.timeInSeconds > 0)) return null;
  const date = DATE.test(swim.date) ? swim.date : fallback.date;
  const meetName = (swim.meetName || fallback.meetName).trim();
  if (!DATE.test(date) || !meetName) return null;
  return {
    eventName: canonicalEventName(swim.distance, swim.stroke, swim.course),
    timeInSeconds: Math.round(swim.timeInSeconds * 100) / 100,
    date,
    meetName: meetName.slice(0, 200),
    course: swim.course,
    splits: swim.splits,
  };
}

/** The meet name and date most of the file's swims share, to prefill the form. */
export function commonMeet(swims: ParsedSwim[]): { meetName: string; date: string } {
  const most = (values: string[]) => {
    const counts = new Map<string, number>();
    for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
  };
  return {
    meetName: most(swims.map((s) => s.meetName.trim())),
    date: most(swims.map((s) => s.date).filter((d) => DATE.test(d))),
  };
}

const COURSES: Course[] = ["SCY", "SCM", "LCM"];
const EVENT = /^(\d{2,4}) (FR|BK|BR|FL|IM) (SCY|SCM|LCM)$/;

/**
 * Check a swim from the request body. Returns a clean copy, or a reason it
 * was refused. The server never trusts the browser's parsing.
 */
export function validateUploadSwim(input: unknown): UploadSwim | string {
  if (!input || typeof input !== "object") return "not an object";
  const v = input as Record<string, unknown>;
  const eventName = typeof v.eventName === "string" ? v.eventName : "";
  const match = EVENT.exec(eventName);
  if (!match) return `unknown event "${eventName.slice(0, 40)}"`;
  const course = v.course as Course;
  if (!COURSES.includes(course) || course !== match[3]) return "course does not match the event";
  const distance = Number(match[1]);
  const time = Number(v.timeInSeconds);
  // Slower than a world record and faster than an hour.
  if (!Number.isFinite(time) || time < distance * 0.2 || time > 3600) return `time ${time} is not believable`;
  const date = typeof v.date === "string" ? v.date : "";
  if (!DATE.test(date) || Number.isNaN(Date.parse(date))) return "missing date";
  const meetName = typeof v.meetName === "string" ? v.meetName.trim().slice(0, 200) : "";
  if (!meetName) return "missing meet name";
  const lengths = lengthsFor(distance, course);
  const splits: Split[] = [];
  if (Array.isArray(v.splits)) {
    for (const raw of v.splits.slice(0, lengths)) {
      const s = raw as Record<string, unknown>;
      const d = Number(s.distance);
      const split = Number(s.splitTime);
      const cumulative = Number(s.cumulativeSplitTime);
      if (![d, split, cumulative].every(Number.isFinite) || d <= 0 || d > distance || split <= 0 || cumulative > time + 0.01) {
        return "splits do not add up";
      }
      splits.push({ distance: d, splitTime: Math.round(split * 100) / 100, cumulativeSplitTime: Math.round(cumulative * 100) / 100 });
    }
  }
  return { eventName, timeInSeconds: Math.round(time * 100) / 100, date, meetName, course, splits };
}

export interface ExistingTime {
  id: number;
  eventName: string;
  timeInSeconds: number;
  /** ISO date or date-time */
  date: string;
  meetName: string;
  splitCount: number;
}

function dayNumber(date: string): number {
  return Math.round(Date.parse(date.slice(0, 10)) / 86_400_000);
}

/**
 * The same swim seen twice: same event and time within a day. Uploaded files
 * and the USA Swimming sync name meets differently, so the name is ignored.
 */
export function sameSwim(
  a: { eventName: string; timeInSeconds: number; date: string },
  b: { eventName: string; timeInSeconds: number; date: string },
  days = 1
): boolean {
  return (
    a.eventName === b.eventName &&
    Math.abs(a.timeInSeconds - b.timeInSeconds) < 0.005 &&
    Math.abs(dayNumber(a.date) - dayNumber(b.date)) <= days
  );
}

export type PlanStatus = "new" | "duplicate" | "adds-splits";

export interface PlannedSwim extends UploadSwim {
  status: PlanStatus;
  existingId: number | null;
  /** Fastest earlier time in this event, if any. */
  previousBest: number | null;
  isBest: boolean;
}

export function planUpload(swims: UploadSwim[], existing: ExistingTime[]): PlannedSwim[] {
  const seen: UploadSwim[] = [];
  const planned: PlannedSwim[] = [];
  for (const swim of swims) {
    if (seen.some((s) => sameSwim(s, swim))) continue;
    seen.push(swim);
    // A results PDF dates every swim on the meet's first day, so look across a long weekend.
    const match = existing.find((e) => sameSwim(e, swim, 3));
    const status: PlanStatus = !match
      ? "new"
      : match.splitCount === 0 && swim.splits.length > 0
        ? "adds-splits"
        : "duplicate";
    const earlier = existing.filter(
      (e) => e.eventName === swim.eventName && dayNumber(e.date) < dayNumber(swim.date) && e.id !== match?.id
    );
    const previousBest = earlier.length ? Math.min(...earlier.map((e) => e.timeInSeconds)) : null;
    planned.push({
      ...swim,
      status,
      existingId: match?.id ?? null,
      previousBest,
      isBest: previousBest != null && swim.timeInSeconds < previousBest - 0.005,
    });
  }
  // Swims we already had keep their (official) meet name; give the new swims
  // from the same meet that name too, so the meet doesn't show up twice.
  for (const swim of planned) {
    if (swim.status !== "new") continue;
    const sibling = planned.find(
      (p) => p.existingId != null && Math.abs(dayNumber(p.date) - dayNumber(swim.date)) <= 3
    );
    const official = sibling ? existing.find((e) => e.id === sibling.existingId) : undefined;
    if (official) swim.meetName = official.meetName;
  }
  return planned.sort((a, b) => a.date.localeCompare(b.date) || a.eventName.localeCompare(b.eventName));
}
