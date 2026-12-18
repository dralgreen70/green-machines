import { lengthsFor } from "../race/events";
import type { Course, ParsedSwim, Split, Stroke } from "../race/types";

/**
 * Screenshot import: a parent snaps their swimmer's results in Meet Mobile
 * (or any results app or web page), Claude reads the picture into the JSON
 * below, and this module turns that into the same ParsedSwim rows a results
 * file gives. From there the normal "who's who", preview and confirm flow
 * takes over, so nothing is saved until the parent checks it.
 */

export const SCREENSHOT_LIMITS = {
  /** Screenshots per request. */
  maxImages: 6,
  /** Bytes per image after the browser shrinks it. */
  maxBytes: 3_500_000,
  /** Requests per browser session per hour. */
  perHour: 20,
  mediaTypes: ["image/jpeg", "image/png", "image/webp", "image/gif"] as const,
};

export type ScreenshotMediaType = (typeof SCREENSHOT_LIMITS.mediaTypes)[number];

const STROKES: Stroke[] = ["freestyle", "backstroke", "breaststroke", "butterfly", "im"];
const COURSES: Course[] = ["SCY", "SCM", "LCM"];

/** JSON schema for the model's answer (structured outputs). */
export const SCREENSHOT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["swims", "problem"],
  properties: {
    swims: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["firstName", "lastName", "distance", "stroke", "course", "time", "date", "meetName", "splits"],
        properties: {
          firstName: { type: "string" },
          lastName: { type: "string" },
          distance: { type: "integer" },
          stroke: { type: "string", enum: STROKES },
          course: { type: "string", enum: COURSES },
          time: { type: "string", description: "Final time exactly as shown, e.g. 1:05.32" },
          date: { type: "string", description: "YYYY-MM-DD, or empty if not shown" },
          meetName: { type: "string", description: "Meet name as shown, or empty if not shown" },
          splits: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["distance", "time"],
              properties: {
                distance: { type: "integer", description: "Distance swum at this split, e.g. 50, 100" },
                time: { type: "string", description: "Cumulative (running) time at that distance" },
              },
            },
          },
        },
      },
    },
    problem: {
      type: "string",
      description: "Empty if results were read. Otherwise one short sentence for the parent on why not.",
    },
  },
} as const;

export const SCREENSHOT_PROMPT = `These are screenshots a swim parent took of meet results, usually from the Meet Mobile app, sometimes from a results web page or a printed sheet.

List every completed individual swim you can read. For each one:
- firstName, lastName: the swimmer, as shown. If the screen is one swimmer's page, use the name at the top for every row.
- distance and stroke: from the event, e.g. "Girls 10 & Under 100 Yard Butterfly" is 100 butterfly. Individual medley is "im".
- course: "Yard" or "Y" means SCY. For meters, use LCM when the screen says long course, a 50 meter pool, or the time ends in L; use SCM when it says short course or the time ends in S. If meters and it doesn't say, use LCM for a meet from May through August and SCM otherwise.
- time: the final time exactly as printed, without letters or marks after it.
- date: the day of the swim as YYYY-MM-DD if shown, else the meet's first day, else empty.
- meetName: the meet's name if it is on screen, else empty.
- splits: the running (cumulative) time at each split distance, only if shown; otherwise an empty list.

Skip relays, scratches, no-shows, disqualifications (DQ, NS, SCR, DNF), and seed or entry times that are not results. Copy only what you can see; never guess a time. If two screenshots show the same swim, list it once.

If nothing readable is a swim result, return no swims and say why in "problem" in one short, friendly sentence, e.g. "This looks like a heat sheet, not results."`;

export interface ScreenshotOutput {
  swims: Array<{
    firstName: string;
    lastName: string;
    distance: number;
    stroke: string;
    course: string;
    time: string;
    date: string;
    meetName: string;
    splits: Array<{ distance: number; time: string }>;
  }>;
  problem: string;
}

const TIME = /^(?:(\d{1,2}):)?(\d{1,2}(?:\.\d{1,2})?)$/;

/** "1:05.32" → 65.32. Null for anything that isn't a plain swim time. */
export function readTime(text: string): number | null {
  const cleaned = text.trim().replace(/[A-Za-z*#]+$/, "").trim();
  const m = TIME.exec(cleaned);
  if (!m) return null;
  const secs = Number(m[2]);
  if (m[1] != null && secs >= 60) return null;
  const total = Number(m[1] ?? 0) * 60 + secs;
  return total > 0 ? Math.round(total * 100) / 100 : null;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DISTANCES = [25, 50, 100, 200, 400, 500, 800, 1000, 1500, 1650];

function readSplits(raw: ScreenshotOutput["swims"][number]["splits"], distance: number, time: number): Split[] {
  const points = (Array.isArray(raw) ? raw : [])
    .map((s) => ({ distance: Number(s?.distance), at: readTime(String(s?.time ?? "")) }))
    .filter((s): s is { distance: number; at: number } => s.at != null && s.distance > 0 && s.distance < distance)
    .sort((a, b) => a.distance - b.distance);
  const splits: Split[] = [];
  let last = 0;
  for (const p of points) {
    if (p.at <= last || p.at >= time) return []; // not cumulative: don't trust any of it
    if (splits.length && splits[splits.length - 1].distance === p.distance) continue;
    splits.push({ distance: p.distance, splitTime: Math.round((p.at - last) * 100) / 100, cumulativeSplitTime: p.at });
    last = p.at;
  }
  if (!splits.length) return [];
  splits.push({ distance, splitTime: Math.round((time - last) * 100) / 100, cumulativeSplitTime: time });
  return splits;
}

/**
 * Turn the model's answer into parsed swims. Anything that doesn't look like
 * a real swim is dropped here, and the server checks every row again before
 * it is saved.
 */
export function screenshotToSwims(output: unknown): { swims: ParsedSwim[]; dropped: number; problem: string } {
  const o = (output ?? {}) as Partial<ScreenshotOutput>;
  const rows = Array.isArray(o.swims) ? o.swims : [];
  const swims: ParsedSwim[] = [];
  const seen = new Set<string>();
  let dropped = 0;
  for (const row of rows) {
    const stroke = STROKES.find((s) => s === row?.stroke);
    const course = COURSES.find((c) => c === row?.course);
    const distance = Number(row?.distance);
    const time = readTime(String(row?.time ?? ""));
    const firstName = String(row?.firstName ?? "").trim();
    const lastName = String(row?.lastName ?? "").trim();
    if (!stroke || !course || !DISTANCES.includes(distance) || time == null || time < distance * 0.2 || !firstName) {
      dropped++;
      continue;
    }
    const date = DATE.test(String(row.date ?? "")) && !Number.isNaN(Date.parse(row.date)) ? row.date : "";
    const key = `${firstName.toLowerCase()}|${lastName.toLowerCase()}|${distance}|${stroke}|${course}|${time}`;
    if (seen.has(key)) continue;
    seen.add(key);
    swims.push({
      firstName,
      lastName,
      isMinor: true,
      eventName: `${distance} ${stroke}`,
      distance,
      stroke,
      course,
      timeInSeconds: time,
      splits: readSplits(row.splits, distance, time).slice(0, lengthsFor(distance, course)),
      meetName: String(row.meetName ?? "").trim().slice(0, 200),
      date,
    });
  }
  const problem = typeof o.problem === "string" ? o.problem.trim().slice(0, 300) : "";
  return { swims, dropped, problem };
}
