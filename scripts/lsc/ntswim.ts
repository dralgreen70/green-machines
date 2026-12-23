/**
 * North Texas Swimming (ntswim.org) is a Commit Swimming site. The public
 * meet list is JSON at utility.commitswimming.com. Each meet's "PDF Results"
 * custom field points at a filestack PDF, which is a Meet Manager results
 * report (often two columns, with interval splits under each swim).
 *
 * The feed rejects a window longer than five months, so the year is read in
 * three-month chunks. A meet with no PDF yet is skipped.
 */

import { fetchBytes, fetchText, mapPool } from "./http";
import { swimsFromPdf } from "./pdf-results";
import type { CollectOptions, Collected, CourseCode, LscSwim } from "./types";

const API = "https://utility.commitswimming.com";
const SUPER_TEAM = "RdRAh8pEzeuEbkhzi";
const PDF_FIELD_FALLBACK = "m8D3g5ApT6m8RbtnH";
const PDF_CAP = 25_000_000;

interface CustomField {
  fieldId?: string;
  value?: unknown;
}

interface NtMeetRecord {
  _id?: string;
  superTeamMeetId?: string;
  userTitle?: string;
  titleEventsFile?: string;
  startDateTime?: string;
  endDateTime?: string;
  course?: string;
  customFields?: CustomField[];
}

export interface NtMeet {
  id: string;
  name: string;
  start: string;
  end: string;
  course: CourseCode;
  pdfUrl: string;
  pdfName: string;
}

export function monthWindows(since: string, until: string): { start: string; end: string }[] {
  const windows: { start: string; end: string }[] = [];
  let cursor = since.slice(0, 10);
  const last = until.slice(0, 10);
  while (cursor <= last) {
    const end = addMonths(cursor, 3);
    windows.push({ start: cursor, end: end < last ? end : addDays(last, 1) });
    cursor = end;
  }
  return windows;
}

function addMonths(day: string, months: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const next = new Date(Date.UTC(year!, (month ?? 1) - 1 + months, date ?? 1));
  return next.toISOString().slice(0, 10);
}

function addDays(day: string, days: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const next = new Date(Date.UTC(year!, (month ?? 1) - 1, (date ?? 1) + days));
  return next.toISOString().slice(0, 10);
}

/** Commit stores local noon as UTC. Report the calendar day in Central time. */
export function centralDay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function courseOf(value: string | undefined): CourseCode {
  const upper = (value ?? "").toUpperCase();
  if (upper.includes("LCM") || upper === "LC") return "LCM";
  if (upper.includes("SCM")) return "SCM";
  return "SCY";
}

export function pdfFromMeet(meet: NtMeetRecord, pdfFieldId: string): { url: string; name: string } | null {
  const field = (meet.customFields ?? []).find((item) => item.fieldId === pdfFieldId);
  const value = field?.value;
  if (!value) return null;
  if (typeof value === "string") {
    return /^https?:\/\//i.test(value) ? { url: value, name: "results.pdf" } : null;
  }
  if (typeof value === "object" && value && "url" in value) {
    const url = String((value as { url?: unknown }).url ?? "");
    const name = String((value as { name?: unknown }).name ?? "results.pdf");
    return /^https?:\/\//i.test(url) ? { url, name } : null;
  }
  return null;
}

export function meetsFromFeed(records: NtMeetRecord[], pdfFieldId: string): NtMeet[] {
  const meets: NtMeet[] = [];
  for (const record of records) {
    const pdf = pdfFromMeet(record, pdfFieldId);
    const start = centralDay(record.startDateTime ?? "");
    if (!pdf || !start) continue;
    const end = centralDay(record.endDateTime ?? "") || start;
    const name = (record.userTitle || record.titleEventsFile || "North Texas meet").trim();
    meets.push({
      id: record.superTeamMeetId || record._id || pdf.url,
      name: name.slice(0, 200),
      start,
      end: end < start ? start : end,
      course: courseOf(record.course),
      pdfUrl: pdf.url,
      pdfName: pdf.name,
    });
  }
  return meets;
}

async function pdfFieldId(): Promise<string> {
  const body = await fetchText(`${API}/website-data-2a?superTeamId=${SUPER_TEAM}`);
  const data = JSON.parse(body) as { superTeam?: { meetCustomFields?: { _id?: string; name?: string; removed?: boolean }[] } };
  const fields = data.superTeam?.meetCustomFields ?? [];
  const pdf = fields.find((field) => /pdf results/i.test(field.name ?? "") && !field.removed);
  return pdf?._id || PDF_FIELD_FALLBACK;
}

export async function collectNorthTexas(options: CollectOptions): Promise<Collected> {
  options.log?.("North Texas: fetching meet list");
  const fieldId = await pdfFieldId();
  const records: NtMeetRecord[] = [];
  for (const window of monthWindows(options.since, options.until)) {
    const params = new URLSearchParams({
      superTeamId: SUPER_TEAM,
      startDate: `${window.start}T00:00:00.000Z`,
      endDate: `${window.end}T00:00:00.000Z`,
    });
    const body = await fetchText(`${API}/website-meets-range?${params}`);
    const data = JSON.parse(body) as { meets?: NtMeetRecord[]; error?: string };
    if (data.error) throw new Error(`North Texas meet list: ${data.error}`);
    if (!Array.isArray(data.meets)) throw new Error("North Texas meet list did not include meets");
    records.push(...data.meets);
  }
  const uniqueRecords = new Map<string, NtMeetRecord>();
  for (const record of records) {
    const id = record.superTeamMeetId || record._id || `${record.startDateTime}|${record.userTitle}`;
    uniqueRecords.set(id, record);
  }
  const byId = new Map<string, NtMeet>();
  for (const meet of meetsFromFeed([...uniqueRecords.values()], fieldId)) {
    if (meet.end < options.since || meet.start > options.until) continue;
    byId.set(meet.id, meet);
  }
  const all = [...byId.values()].map((meet) => ({ meet, readers: options.readersOf?.(meet.pdfUrl, meet.end) ?? options.swimmers }));
  const list = all.filter((item) => item.readers.length);
  options.log?.(`North Texas: ${uniqueRecords.size} meets listed, ${all.length} with PDFs in range, ${list.length} to read`);
  const read: string[] = [];
  const failed: string[] = [];
  const swims: LscSwim[] = [];
  const errors: string[] = [];
  let files = 0;
  let done = 0;
  await mapPool(list, 3, async ({ meet, readers }) => {
    try {
      const bytes = await fetchBytes(meet.pdfUrl, PDF_CAP);
      const found = await swimsFromPdf(bytes, {
        name: meet.name,
        start: meet.start,
        end: meet.end,
        course: meet.course,
        source: "north-texas",
      }, readers);
      files += 1;
      read.push(meet.pdfUrl);
      swims.push(...found);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push(`${meet.start} ${meet.name}: ${message}`);
      failed.push(meet.pdfUrl);
    } finally {
      done += 1;
      if (done % 20 === 0 || done === list.length) {
        options.log?.(`North Texas: read ${done}/${list.length} PDFs`);
      }
    }
  });
  return { meetsDiscovered: uniqueRecords.size, meetsWithFiles: files, filesSkipped: all.length - list.length, swims, errors, read, failed };
}
