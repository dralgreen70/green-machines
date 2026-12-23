/**
 * Read a Meet Manager results PDF into individual swims.
 *
 * Championship PDFs are two columns. Text items are placed by their x/y, the
 * page is split into columns, and each column is read top to bottom. A result
 * line is place, "Last, First", age, team, time. Splits are the following
 * lines of bare times (interval splits), or extra times on the result line
 * when they add up to the finish.
 *
 * Relay events are skipped. DQ, NS, and exhibition (X) times are skipped.
 * The PDF rarely has a per-event date, so every swim gets the meet's first day.
 * Shared by the sync and the upload page, where it runs in the browser.
 */

import { courseFromText, eventTitle, parseRaceTime, strokeFromText } from "./events";
import { profileIsMinor, splitPersonName } from "./privacy";
import { parseSplitField, splitsFromCumulative } from "./timing";
import type { Course, ParsedSwim, ParseReport, Split, Stroke } from "./types";

export interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  width?: number;
}

export type SwimRound = "final" | "prelim" | "timed" | "";

const LIGATURES: Record<string, string> = {
  // This Meet Manager font extracts the letter f as a Greek beta.
  "\u03D0": "f",
  "\uFB00": "ff",
  "\uFB01": "fi",
  "\uFB02": "fl",
  "\uFB03": "ffi",
  "\uFB04": "ffl",
};

export function normalizePdfText(text: string): string {
  return text.replace(/[\u03D0\uFB00-\uFB04]/g, (char) => LIGATURES[char] ?? char);
}

/** X where the right column starts, or null for a single-column page. */
export function columnSplit(items: PdfTextItem[]): number | null {
  const eventXs = items.filter((item) => /^\(?Event(?:\s+\d+\b.*)?$/.test(item.str.trim())).map((item) => item.x);
  if (eventXs.length >= 2) {
    const left = Math.min(...eventXs);
    const right = Math.max(...eventXs);
    if (right - left > 100) return right - 8;
  }
  const xs = items.map((item) => item.x).sort((a, b) => a - b);
  let bestGap = 0;
  let bestAt = 0;
  for (let index = 1; index < xs.length; index += 1) {
    const gap = xs[index]! - xs[index - 1]!;
    const mid = (xs[index]! + xs[index - 1]!) / 2;
    if (gap > bestGap && mid > 240 && mid < 380) {
      bestGap = gap;
      bestAt = mid;
    }
  }
  return bestGap > 25 ? bestAt : null;
}

export function linesFromItems(items: PdfTextItem[], stickySplit: number | null = null): { lines: string[]; split: number | null } {
  const meaningful = items
    .filter((item) => item.str && item.str.trim())
    .map((item) => ({ ...item, str: normalizePdfText(item.str) }));
  if (!meaningful.length) return { lines: [], split: stickySplit };
  let split = columnSplit(meaningful);
  if (split == null && stickySplit != null) {
    const left = meaningful.some((item) => item.x < stickySplit! - 20);
    const right = meaningful.some((item) => item.x > stickySplit! + 20);
    if (left && right) split = stickySplit;
  }
  const columns = split == null ? [meaningful] : [meaningful.filter((item) => item.x < split!), meaningful.filter((item) => item.x >= split!)];
  const lines: string[] = [];
  for (const column of columns) {
    for (const row of rowsOf(column)) {
      const line = joinRow(row);
      if (line) lines.push(line);
    }
  }
  return { lines, split: split ?? stickySplit };
}

function rowsOf(items: PdfTextItem[]): PdfTextItem[][] {
  const rows: { y: number; items: PdfTextItem[] }[] = [];
  const ordered = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  for (const item of ordered) {
    const row = rows.find((candidate) => Math.abs(candidate.y - item.y) < 2);
    if (row) row.items.push(item);
    else rows.push({ y: item.y, items: [item] });
  }
  return rows.map((row) => row.items);
}

function joinRow(items: PdfTextItem[]): string {
  const parts = [...items].sort((a, b) => a.x - b.x);
  let text = "";
  let end = Number.NEGATIVE_INFINITY;
  for (const part of parts) {
    if (text && part.x - end > 0.6) text += " ";
    text += part.str;
    end = part.x + (part.width ?? Math.max(part.str.length, 1) * 4);
  }
  return text.replace(/\s+/g, " ").trim();
}

export interface EventHeader {
  distance: number;
  stroke: Stroke;
  course: Course;
  relay: boolean;
  label: string;
}

function eventFromLine(line: string, fallback: Course): EventHeader | null {
  if (!/^Event\s+\d+\b/i.test(line)) return null;
  const description = line.replace(/^Event\s+\d+\s+/i, "").trim();
  if (/relay/i.test(description)) {
    return { distance: 0, stroke: "freestyle", course: fallback, relay: true, label: description };
  }
  const distanceMatch =
    description.match(/(\d{2,4})\s+(?:LC\s+|SC\s+|Short Course\s+|Long Course\s+)?(Yard|Yd|Meter|Metre|SCY|SCM|LCM)\b/i) ??
    description.match(/(\d{2,4})\s+(?:Freestyle|Free|Backstroke|Back|Breaststroke|Breast|Butterfly|Fly|Individual Medley|IM)\b/i);
  const stroke = strokeFromText(description);
  if (!distanceMatch || !stroke) return null;
  const course = courseFromText(description) ?? (/\bmeter/i.test(description) ? "LCM" : fallback);
  return { distance: Number(distanceMatch[1]), stroke, course, relay: false, label: description };
}

function roundFromLine(line: string): SwimRound | null {
  if (/prelim/i.test(line)) return "prelim";
  if (/\btimed\s+final/i.test(line)) return "timed";
  if (/\bfinal/i.test(line)) return "final";
  return null;
}

const TIME_TOKEN = /^(?:X)?(?:\d{1,2}:\d{2}\.\d{2}|\d{1,2}\.\d{2})$/i;
const NON_TIME = /^(?:NT|NS|DQ|SCR|DNF|DNS|DFS)$/i;

function splitResultTail(tail: string): { time: number; inline: number[] } | null {
  const tokens = tail.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return null;
  if (tokens.some((token) => NON_TIME.test(token.replace(/[YSL]$/i, "")))) return null;
  const times: number[] = [];
  for (const token of tokens) {
    if (/^X/i.test(token)) return null;
    const value = parseRaceTime(token);
    if (value == null || !TIME_TOKEN.test(token)) return null;
    times.push(value);
  }
  if (times.length === 1) return { time: times[0]!, inline: [] };
  const sum = (values: number[]) => Math.round(values.reduce((total, value) => total + value, 0) * 100) / 100;
  if (Math.abs(sum(times.slice(1)) - times[0]!) < 0.08) return { time: times[0]!, inline: times.slice(1) };
  if (Math.abs(sum(times.slice(0, -1)) - times[times.length - 1]!) < 0.08) {
    return { time: times[times.length - 1]!, inline: times.slice(0, -1) };
  }
  return { time: times[times.length - 1]!, inline: [] };
}

const RESULT_LINE = /^(\*{0,2}\s*)?(\d{1,3}|--)\s+(.+?)\s+(\d{1,2})\s+([A-Za-z][A-Za-z0-9]{0,10}(?:-[A-Za-z0-9]{1,4})?)\s+(\S.*?)$/;
const SPLIT_LINE = /^(?:\d{1,2}:\d{2}\.\d{2}|\d{1,2}\.\d{2})(?:\s+(?:\d{1,2}:\d{2}\.\d{2}|\d{1,2}\.\d{2}))*$/;

/** Cumulative times with the interval in brackets: "28.20  1:00.35 (32.15)". */
const CUMULATIVE_LINE = /^(?:r:[+-]?\d+\.\d+\s+)?\d{1,2}(?::\d{2})?\.\d{2}(?:\s+(?:\d{1,2}:)?\d{1,2}\.\d{2}\s*\((?:\d{1,2}:)?\d{1,2}\.\d{2}\))+$|^(?:(?:\d{1,2}:)?\d{1,2}\.\d{2}\s*\((?:\d{1,2}:)?\d{1,2}\.\d{2}\)\s*)+$/;

export function isCumulativeLine(line: string): boolean {
  return CUMULATIVE_LINE.test(line.trim());
}

/** Place, "Last, First", age, any team name, then the times. */
const LOOSE_RESULT_LINE = /^(\*{0,2}\s*)?(\d{1,3}|-{1,3})\s+([A-Za-z][^,\d]*,\s*[A-Za-z][^\d]*?)\s+(\d{1,2})\s+([A-Za-z].*?)\s+((?:NT|X?(?:\d{1,2}:)?\d{1,2}\.\d{2}[YSL]?)(?:\s.*)?)$/;

/** Drop an NT seed, and the points, cut letters and marks that can follow a time. */
function tidyTail(tail: string): string {
  const tokens = tail.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && /^NT$/i.test(tokens[0]!)) tokens.shift();
  while (tokens.length > 1 && /^(?:[A-Z]{1,5}|[*#$!@%&^+]+|\d{1,3}(?:\.5)?)$/.test(tokens[tokens.length - 1]!) && !NON_TIME.test(tokens[tokens.length - 1]!)) tokens.pop();
  return tokens.map((t) => t.replace(/(\d)[*#$!@%&A-Z]+$/, "$1")).join(" ");
}

export function isSplitLine(line: string): boolean {
  return SPLIT_LINE.test(line.trim());
}

export interface DraftResult {
  firstName: string;
  lastName: string;
  team: string;
  age: number;
  time: number;
  inline: number[];
  following: string[];
  round: SwimRound;
  event: EventHeader;
}

/**
 * Parse already-reconstructed, single-column lines (one column, then the next).
 * Returns every individual result, not yet filtered to the roster.
 *
 * `loose` is for files people upload, which come in more layouts: full team
 * names, a seed of NT, points or cut letters after the time, "#12 Girls…".
 */
export function parseResultLines(lines: string[], fallbackCourse: Course, loose = false): DraftResult[] {
  const drafts: DraftResult[] = [];
  let event: EventHeader | null = null;
  let round: SwimRound = "";
  let current: DraftResult | null = null;

  const flush = () => {
    if (current) drafts.push(current);
    current = null;
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const header = eventFromLine(loose ? line.replace(/^\(?(?:#|Event\s+#?)\s*(\d+)/i, "Event $1") : line, fallbackCourse);
    if (header) {
      flush();
      event = header;
      round = "";
      continue;
    }
    const nextRound = roundFromLine(line);
    if (nextRound && !RESULT_LINE.test(line) && !/\bname\b/i.test(line)) {
      flush();
      round = nextRound;
      continue;
    }
    if (!event || event.relay) {
      current = null;
      continue;
    }
    if (current && (isSplitLine(line) || isCumulativeLine(line))) {
      current.following.push(line);
      continue;
    }
    const match = (loose ? line.match(LOOSE_RESULT_LINE) : null) ?? line.match(RESULT_LINE);
    if (!match || !match[3]!.includes(",")) {
      // A name fragment from the other column often sits between a result and
      // its splits. Leave the result open until the next real result.
      continue;
    }
    const tail = splitResultTail(loose ? tidyTail(match[6]!.trim()) : match[6]!.trim());
    flush();
    if (!tail) continue;
    const person = splitPersonName(match[3]!.trim());
    if (!person.firstName || !person.lastName) continue;
    current = {
      firstName: person.firstName,
      lastName: person.lastName,
      team: match[5]!.toUpperCase(),
      age: Number(match[4]),
      time: tail.time,
      inline: tail.inline,
      following: [],
      round,
      event,
    };
  }
  flush();
  return drafts;
}

function sumTimes(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .reduce((total, token) => total + (parseRaceTime(token) ?? 0), 0);
}

/**
 * Two-column finals interleave the other lane's single split with this
 * swimmer's split rows. Rows of two or more times are this swimmer. Stop
 * once they add up to the finish so the next swimmer's rows are not included.
 */
function splitTextFromLines(lines: string[], finish: number): string {
  const multi = lines.filter((line) => line.trim().split(/\s+/).length >= 2);
  const pool = multi.length ? multi : lines;
  const chosen: string[] = [];
  let sum = 0;
  for (const line of pool) {
    const next = Math.round((sum + sumTimes(line)) * 100) / 100;
    if (chosen.length && next > finish + 0.25) break;
    chosen.push(line);
    sum = next;
    if (Math.abs(sum - finish) <= 0.2) break;
  }
  return Math.abs(sum - finish) <= 0.2 ? chosen.join(" ") : "";
}

function cumulativeSplits(draft: DraftResult): Split[] {
  const times = draft.following
    .join(" ")
    .replace(/r:[+-]?\d+\.\d+/g, " ")
    .replace(/\([^)]*\)/g, " ")
    .trim()
    .split(/\s+/)
    .map((token) => parseRaceTime(token))
    .filter((t): t is number => t != null);
  const rising = times.every((t, i) => i === 0 || t > times[i - 1]!);
  // Only believed when they run all the way to the finish.
  if (times.length < 2 || !rising || Math.abs(times[times.length - 1]! - draft.time) > 0.05) return [];
  return splitsFromCumulative(times, draft.event.distance / times.length);
}

export function splitsFor(draft: DraftResult): Split[] {
  if (draft.following.some(isCumulativeLine)) return cumulativeSplits(draft);
  const text = draft.following.length
    ? splitTextFromLines(draft.following, draft.time)
    : draft.inline.map((value) => value.toFixed(2)).join(" ");
  if (!text.trim()) return [];
  const parsed = parseSplitField(text, draft.time, draft.event.distance);
  if (!parsed.length) return [];
  const last = parsed[parsed.length - 1]!;
  if (last.distance > draft.event.distance + 1) return [];
  return parsed.map((split) => ({
    distance: split.distance,
    splitTime: split.splitTime,
    cumulativeSplitTime: split.cumulativeSplitTime,
  }));
}

function believable(time: number, distance: number): boolean {
  return time > distance * 0.2 && time < 3600;
}

/** Meet Manager's page header: "Fall Open - 11/14/2026 to 11/15/2026". */
export function meetFromLines(lines: string[]): { name: string; start: string } | null {
  for (const line of lines.slice(0, 40)) {
    const match = line.match(/^(.{3,120}?)\s+-\s+(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+to\s+\d{1,2}\/\d{1,2}\/\d{4})?\s*$/);
    if (match) return { name: match[1]!.trim(), start: `${match[4]}-${match[2]!.padStart(2, "0")}-${match[3]!.padStart(2, "0")}` };
  }
  return null;
}

/** The text of a PDF as lines, one column after the other. */
export async function pdfLines(bytes: Uint8Array): Promise<string[]> {
  const { extractTextItems, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(bytes);
  const extracted = await extractTextItems(pdf);
  const lines: string[] = [];
  let sticky: number | null = null;
  for (const page of extracted.items) {
    const built = linesFromItems(page, sticky);
    sticky = built.split;
    lines.push(...built.lines);
  }
  return lines;
}

/** Every individual swim in uploaded results lines, for the preview. */
export function swimsFromPdfLines(lines: string[]): ParseReport {
  const report: ParseReport = { format: "meet-manager", swims: [], warnings: [], errors: [] };
  if (!lines.length) {
    report.errors.push("this PDF is a picture, with no text to read. Try screenshots instead, or ask the meet for the Hy-Tek results (.zip)");
    return report;
  }
  const meet = meetFromLines(lines);
  for (const draft of parseResultLines(lines, "SCY", true)) {
    if (!believable(draft.time, draft.event.distance)) continue;
    const { distance, stroke, course } = draft.event;
    const swim: ParsedSwim = {
      firstName: draft.firstName,
      lastName: draft.lastName,
      isMinor: profileIsMinor({ age: draft.age }),
      age: draft.age,
      team: draft.team,
      eventName: eventTitle(distance, stroke, course),
      distance,
      stroke,
      course,
      timeInSeconds: draft.time,
      splits: splitsFor(draft),
      meetName: meet?.name ?? "",
      date: meet?.start ?? "",
    };
    report.swims.push(swim);
  }
  if (!report.swims.length) {
    report.errors.push(
      lines.some((line) => /\bpsych sheet\b|\bheat sheet\b|\bmeet program\b/i.test(line))
        ? "this looks like a heat or psych sheet, from before the meet. Add the results PDF instead"
        : "the layout isn't one we can read. Ask the meet for the Hy-Tek results (.zip, .hy3 or .cl2), or use screenshots"
    );
  } else if (meet) report.warnings.push("The PDF doesn't say which day each swim was, so all of them get the meet's first day.");
  return report;
}

export async function parseMeetPdf(bytes: Uint8Array): Promise<ParseReport> {
  let lines: string[];
  try {
    lines = await pdfLines(bytes);
  } catch (error) {
    const locked = /password/i.test(error instanceof Error ? `${error.name} ${error.message}` : "");
    return {
      format: "unknown",
      swims: [],
      warnings: [],
      errors: [locked ? "this PDF has a password on it" : "couldn't open this PDF. It may be damaged"],
    };
  }
  return swimsFromPdfLines(lines);
}
