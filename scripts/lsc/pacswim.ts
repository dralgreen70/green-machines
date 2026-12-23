/**
 * Pacific Swimming (pacswim.org) posts each meet's Hy-Tek results as a zip
 * on /swim-meet-results?year=YYYY. The zip holds a .hy3 (preferred, it has
 * splits and the full meet name) and usually a .cl2/.sd3 of the same meet.
 * Parsing goes through the shared `parseHyTek` reader.
 *
 * Meets that never get a zip (a club block party, a meet hosted outside the
 * LSC) are not on this page and will not sync.
 */

import { unzipSync } from "fflate";
import { parseHyTek } from "../../src/lib/race/hytek";
import type { ParsedSwim } from "../../src/lib/race/types";
import { canonicalEventName } from "../../src/lib/uploads/plan";
import { fetchBytes, fetchText, mapPool } from "./http";
import { matchSwimmer, withHints } from "./matcher";
import type { CollectOptions, Collected, CourseCode, LscSwim, TrackedSwimmer } from "./types";

const ORIGIN = "https://www.pacswim.org";
const ZIP_CAP = 30_000_000;

export interface PacMeet {
  name: string;
  start: string;
  end: string;
  course: CourseCode;
  zipUrl: string;
}

const MONTH: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function decodeHtml(value: string): string {
  return value
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&bull;/gi, "•")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/\s+/g, " ")
    .trim();
}

function isoDay(year: number, month: number, day: number): string {
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return "";
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** "Dec. 12 - Dec. 13" in a 2026 section → start 2026-12-12, end 2026-12-13. */
export function parsePacDateRange(text: string, year: number): { start: string; end: string } | null {
  const parts = [...text.matchAll(/([A-Za-z]+)\.?\s+(\d{1,2})/g)];
  if (!parts.length) return null;
  const dated = parts.map((part) => {
    const month = MONTH[part[1]!.slice(0, 3).toLowerCase()] ?? 0;
    return { month, day: Number(part[2]) };
  });
  const first = dated[0]!;
  const last = dated[dated.length - 1]!;
  const endYear = last.month && first.month && last.month < first.month ? year + 1 : year;
  const start = isoDay(year, first.month, first.day);
  const end = isoDay(endYear, last.month, last.day);
  if (!start || !end) return null;
  return { start, end };
}

function courseFromCell(text: string): CourseCode {
  const upper = text.toUpperCase();
  if (/\bLCM\b|\bLONG COURSE\b/.test(upper)) return "LCM";
  if (/\bSCM\b/.test(upper)) return "SCM";
  return "SCY";
}

function absolute(href: string): string {
  if (/^https?:\/\//i.test(href)) return href;
  return `${ORIGIN}${href.startsWith("/") ? "" : "/"}${href}`;
}

/**
 * Pull meet rows and their results zip from one year page. A meet with no
 * zip yet is omitted. When a cell has several zips, the revised file wins.
 */
export function parsePacResultsHtml(html: string): { meets: PacMeet[]; rows: number } {
  const meets: PacMeet[] = [];
  let rows = 0;
  const sections = html.split(/<h2\b[^>]*>/i).slice(1);
  for (const section of sections) {
    const headingEnd = section.search(/<\/h2>/i);
    const heading = decodeHtml(headingEnd >= 0 ? section.slice(0, headingEnd) : "");
    const year = Number(heading.match(/(20\d{2})/)?.[1] ?? "");
    if (!year) continue;
    const body = headingEnd >= 0 ? section.slice(headingEnd) : section;
    const rawRows = body.split(/<tr\b/i).slice(1);
    for (const raw of rawRows) {
      if (!/class="(?:date|meet|res)"/i.test(raw)) continue;
      const cells = [...raw.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((match) => match[1] ?? "");
      if (cells.length < 5) continue;
      rows += 1;
      const zips = [...cells[4]!.matchAll(/href="([^"]+\.zip)"/gi)].map((match) => decodeHtml(match[1] ?? ""));
      if (!zips.length) continue;
      const range = parsePacDateRange(decodeHtml(cells[0] ?? ""), year);
      const name = decodeHtml(cells[2] ?? "");
      if (!range || !name) continue;
      const revised = [...zips].reverse().find((href) => /revised/i.test(href));
      meets.push({
        name,
        start: range.start,
        end: range.end,
        course: courseFromCell(decodeHtml(cells[1] ?? "")),
        zipUrl: absolute(revised ?? zips[zips.length - 1]!),
      });
    }
  }
  return { meets, rows };
}

export function chooseMeetName(listing: string, fileName: string): string {
  const posted = listing.trim();
  const fromFile = fileName.trim();
  if (!posted) return fromFile.slice(0, 200);
  if (!fromFile) return posted.slice(0, 200);
  const same =
    posted.startsWith(fromFile) ||
    fromFile.startsWith(posted) ||
    posted.slice(0, 18).toLowerCase() === fromFile.slice(0, 18).toLowerCase();
  const chosen = same ? (posted.length >= fromFile.length ? posted : fromFile) : fromFile;
  return chosen.slice(0, 200);
}

function decodeZipText(bytes: Uint8Array): string {
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  return utf8.includes("\uFFFD") ? new TextDecoder("windows-1252").decode(bytes) : utf8;
}

/** Prefer the largest .hy3. Fall back to .cl2/.sd3, then Meet Manager text. */
export function hyTekTextFromZip(bytes: Uint8Array): { name: string; text: string } | null {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    return null;
  }
  const names = Object.keys(entries).filter((name) => /\.(hy3|cl2|sd3|txt)$/i.test(name) && !name.includes("__MACOSX"));
  const hy3 = names.filter((name) => /\.hy3$/i.test(name));
  const pool = hy3.length ? hy3 : names.filter((name) => /\.(cl2|sd3)$/i.test(name));
  const chosen = (pool.length ? pool : names).sort((a, b) => entries[b]!.length - entries[a]!.length)[0];
  if (!chosen) return null;
  return { name: chosen.split("/").pop() || chosen, text: decodeZipText(entries[chosen]!) };
}

function believable(time: number, distance: number): boolean {
  return time > distance * 0.2 && time < 3600;
}

/**
 * Keep roster swims from one parsed Hy-Tek file. The listing name fills in
 * when the SDIF meet name is the 30-character truncation of the same title.
 */
export function swimsFromHyTek(text: string, filename: string, meet: PacMeet, roster: TrackedSwimmer[]): LscSwim[] {
  const report = parseHyTek(text, filename);
  const hinted = roster.map(withHints);
  const swims: LscSwim[] = [];
  for (const swim of report.swims) {
    if (swim.distance == null || !believable(swim.timeInSeconds, swim.distance)) continue;
    const swimmer = matchSwimmer(hinted, {
      firstName: swim.firstName,
      lastName: swim.lastName,
      team: swim.team,
      teamName: swim.teamName,
    });
    if (!swimmer) continue;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(swim.date) ? swim.date : meet.start;
    swims.push(toLscSwim(swim, swimmer, chooseMeetName(meet.name, swim.meetName), date, meet.course));
  }
  return swims;
}

function toLscSwim(swim: ParsedSwim, swimmer: TrackedSwimmer, meetName: string, date: string, fallback: CourseCode): LscSwim {
  const course = swim.course || fallback;
  return {
    swimmer,
    eventName: canonicalEventName(swim.distance!, swim.stroke, course),
    timeInSeconds: Math.round(swim.timeInSeconds * 100) / 100,
    date,
    meetName,
    course,
    splits: swim.splits.map((split) => ({
      distance: split.distance,
      splitTime: split.splitTime,
      cumulativeSplitTime: split.cumulativeSplitTime,
    })),
    round: "",
    team: swim.team,
    teamName: swim.teamName,
    age: swim.age,
    source: "pacific",
  };
}

function yearsBetween(since: string, until: string): number[] {
  const first = Number(since.slice(0, 4));
  const last = Number(until.slice(0, 4));
  const years: number[] = [];
  for (let year = first; year <= last; year += 1) years.push(year);
  return years;
}

function overlaps(meet: PacMeet, since: string, until: string): boolean {
  return meet.end >= since && meet.start <= until;
}

export async function collectPacific(options: CollectOptions): Promise<Collected> {
  const meets: PacMeet[] = [];
  let discoveredRows = 0;
  for (const year of yearsBetween(options.since, options.until)) {
    const url = `${ORIGIN}/swim-meet-results?year=${year}`;
    options.log?.(`Pacific: fetching ${year} results index`);
    const html = await fetchText(url);
    if (!/resultsTbl|Meet\/Host/i.test(html)) {
      throw new Error(`Pacific results page for ${year} did not contain the meet table`);
    }
    const parsed = parsePacResultsHtml(html);
    discoveredRows += parsed.rows;
    meets.push(...parsed.meets.filter((meet) => overlaps(meet, options.since, options.until)));
  }
  if (discoveredRows === 0) {
    throw new Error("Pacific results pages listed no meets");
  }
  const unique = new Map<string, PacMeet>();
  for (const meet of meets) unique.set(meet.zipUrl, meet);
  const all = [...unique.values()].map((meet) => ({ meet, readers: options.readersOf?.(meet.zipUrl, meet.end) ?? options.swimmers }));
  const list = all.filter((item) => item.readers.length);
  options.log?.(`Pacific: ${all.length} result zips in range, ${list.length} to read`);
  const read: string[] = [];
  const failed: string[] = [];
  const swims: LscSwim[] = [];
  const errors: string[] = [];
  let files = 0;
  let done = 0;
  await mapPool(list, 4, async ({ meet, readers }) => {
    try {
      const bytes = await fetchBytes(meet.zipUrl, ZIP_CAP);
      const file = hyTekTextFromZip(bytes);
      if (!file) {
        errors.push(`${meet.start} ${meet.name}: zip had no Hy-Tek results`);
        failed.push(meet.zipUrl);
        return;
      }
      files += 1;
      swims.push(...swimsFromHyTek(file.text, file.name, meet, readers));
      read.push(meet.zipUrl);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push(`${meet.start} ${meet.name}: ${message}`);
      failed.push(meet.zipUrl);
    } finally {
      done += 1;
      if (done % 25 === 0 || done === list.length) {
        options.log?.(`Pacific: read ${done}/${list.length} zips`);
      }
    }
  });
  return { meetsDiscovered: discoveredRows, meetsWithFiles: files, filesSkipped: all.length - list.length, swims, errors, read, failed };
}
