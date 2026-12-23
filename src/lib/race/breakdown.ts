import { strokeForLength, strokeLabel } from "./events";
import type { Split, Stroke } from "./types";

/** A swim as the breakdown needs it. */
export interface SplitSwim {
  timeInSeconds: number;
  splits: Split[];
}

export interface EventShape {
  distance: number | null;
  stroke: Stroke;
  lengths: number;
}

export interface BreakdownRow {
  from: number;
  to: number;
  /** "Butterfly" in a medley; empty otherwise. */
  stroke: string;
  time: number;
  /** The other swim's time for the same stretch, and seconds gained on it (negative: lost). */
  before: number | null;
  gained: number | null;
  /** Ahead of the other swim at the end of this stretch. */
  ahead: number | null;
}

export interface Half {
  first: number;
  second: number;
}

export interface Breakdown {
  rows: BreakdownRow[];
  /** The stretch that made the most difference, in the direction the whole swim went. */
  key: number | null;
  halves: Half | null;
  halvesBefore: Half | null;
  /** Why there's no comparison, when one was asked for. */
  missing: "this" | "other" | "mismatch" | null;
  summary: string;
}

const round = (n: number) => Math.round(n * 100) / 100;
/** Results come from hand-typed and scanned files too: a split set that misses the finish by more than this isn't trusted. */
const TOLERANCE = 0.06;

/** Distance → time so far, ending at the finish. Null when the splits can't be trusted. */
export function touchTimes(swim: SplitSwim, distance: number): Map<number, number> | null {
  const points = new Map<number, number>();
  let last = 0;
  let at = 0;
  for (const split of [...swim.splits].sort((a, b) => a.distance - b.distance)) {
    const d = Math.round(split.distance);
    if (Math.abs(split.distance - d) > 0.01 || d % 25 !== 0 || d <= at || d > distance) return null;
    if (split.cumulativeSplitTime <= last) return null;
    points.set(d, split.cumulativeSplitTime);
    at = d;
    last = split.cumulativeSplitTime;
  }
  if (at === distance) {
    if (Math.abs(last - swim.timeInSeconds) > TOLERANCE) return null;
  } else if (last >= swim.timeInSeconds) return null;
  // The last touch is the finish, and some files leave it out.
  points.set(distance, swim.timeInSeconds);
  if (points.size < 2) return null;
  // A stretch swum twice as fast as another means a missing or misread split.
  const paces = stretches([...points.keys()], points).map((s) => s.time / (s.to - s.from));
  return Math.max(...paces) > 2.2 * Math.min(...paces) ? null : points;
}

function stretches(marks: number[], points: Map<number, number>) {
  return marks.map((to, i) => {
    const from = i ? marks[i - 1]! : 0;
    return { from, to, time: round(points.get(to)! - (i ? points.get(from)! : 0)) };
  });
}

function halvesOf(points: Map<number, number>, distance: number): Half | null {
  const middle = points.get(distance / 2);
  return middle == null ? null : { first: round(middle), second: round(points.get(distance)! - middle) };
}

const stretchName = (row: Pick<BreakdownRow, "from" | "to" | "stroke">) => (row.stroke ? `the ${row.stroke.toLowerCase()}` : row.from ? `${row.from} to ${row.to}` : `the first ${row.to}`);

/** Where one swim gained or lost time on another. Null when the swim has no usable splits. */
export function breakdown(swim: SplitSwim, other: SplitSwim | null, event: EventShape): Breakdown | null {
  const { distance } = event;
  if (!distance || distance < 50) return null;
  const points = touchTimes(swim, distance);
  const before = other && touchTimes(other, distance);
  if (!points) return null;
  const all = [...points.keys()].sort((a, b) => a - b);
  // Some files split every 25 and others every 50: compare where both have a touch.
  const shared = before ? all.filter((d) => before.has(d)) : [];
  const compare = before && shared.length > 1;
  const marks = compare ? shared : all;
  const mine = stretches(marks, points);
  const theirs = compare ? stretches(marks, before) : null;
  const pool = distance / event.lengths;
  const rows = mine.map((row, i): BreakdownRow => {
    const strokes = event.stroke === "im" ? [row.from, row.to - pool].map((d) => strokeForLength("im", Math.round(d / pool), event.lengths)) : [];
    return {
      ...row,
      stroke: strokes.length && strokes[0] === strokes[1] ? strokeLabel(strokes[0]!) : "",
      before: theirs?.[i]!.time ?? null,
      gained: theirs ? round(theirs[i]!.time - row.time) : null,
      ahead: compare ? round(before.get(row.to)! - points.get(row.to)!) : null,
    };
  });
  const halves = halvesOf(points, distance);
  const halvesBefore = compare ? halvesOf(before, distance) : null;
  const total = compare && other ? round(other.timeInSeconds - swim.timeInSeconds) : 0;
  let key: number | null = null;
  if (total) rows.forEach((row, i) => {
    const toward = row.gained! * Math.sign(total);
    if (toward > 0 && (key == null || toward > rows[key]!.gained! * Math.sign(total))) key = i;
  });
  return {
    rows,
    key,
    halves,
    halvesBefore,
    missing: !other || compare ? null : before ? "mismatch" : "other",
    summary: summarize(rows, key, total, halves, Boolean(compare)),
  };
}

function summarize(rows: BreakdownRow[], key: number | null, total: number, halves: Half | null, compared: boolean): string {
  if (compared && !total) return "Same time, to the hundredth.";
  if (compared && key != null) {
    const row = rows[key]!;
    const amount = Math.abs(row.gained!).toFixed(2);
    return total > 0
      ? `${total.toFixed(2)}s faster. The biggest gain was ${stretchName(row)}: ${amount}s.`
      : `${Math.abs(total).toFixed(2)}s slower. The most was lost in ${stretchName(row)}: ${amount}s.`;
  }
  if (!halves) return "";
  const gap = round(halves.second - halves.first);
  return gap > 0
    ? `The second half was ${gap.toFixed(2)}s slower than the first, which had the dive.`
    : gap < 0
      ? `A negative split: the second half was ${Math.abs(gap).toFixed(2)}s faster than the first.`
      : "Both halves were the same, to the hundredth.";
}
