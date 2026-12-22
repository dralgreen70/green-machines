import { parseCsv } from "./csv";
import { eventTitle, lengthsFor, normalizeCourse, parseRaceTime, poolLengthFor, strokeFromText } from "./events";
import { detectFormat, parseHyTek } from "./hytek";
import { profileIsMinor, splitPersonName } from "./privacy";
import { parseSplitField } from "./timing";
import type { Course, ParseReport, ParsedSwim, Stroke } from "./types";

/**
 * One reader for whatever people have: Hy-Tek files, a CSV or spreadsheet with
 * headings, or times copied from a web page or app. Nothing here saves
 * anything; every swim goes through a preview with `checkSwim` first.
 */
export function parseAnyTimes(text: string, filename = ""): ParseReport {
  const clean = text.replace(/^\uFEFF/, "").replace(/\u00a0/g, " ");
  if (!clean.trim()) return { format: "unknown", swims: [], warnings: [], errors: ["Paste some times, or choose a file."] };
  if (detectFormat(clean.trim(), filename) !== "unknown") return tidy(parseHyTek(clean, filename));
  if (hasTableHeadings(clean)) return tidy(parseCsv(clean));
  return tidy(parsePasted(clean));
}

/** Dates as people write them, to YYYY-MM-DD; empty when it isn't one. */
export function readDate(text: string): string {
  return findDate(text)?.date ?? "";
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?";
// Ranges like "Dec 12-14, 2025" and "11/30/2025 - 12/2/2025" count as their first day.
const DATES: Array<{ pattern: RegExp; read: (m: RegExpMatchArray) => [number, number, number] }> = [
  { pattern: /\b(20\d{2})-(\d{1,2})-(\d{1,2})(?:T[\d:.]+Z?)?\b/, read: (m) => [+m[1]!, +m[2]!, +m[3]!] },
  {
    pattern: /\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2}|\d{2})\b(?:\s*(?:-|–|to)\s*\d{1,2}[/.-]\d{1,2}[/.-](?:20\d{2}|\d{2})\b)?/,
    read: (m) => [+m[3]! < 100 ? 2000 + +m[3]! : +m[3]!, +m[1]!, +m[2]!],
  },
  {
    pattern: new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*(?:-|–|to)\\s*(?:${MONTH}\\s+)?\\d{1,2})?,?\\s+(20\\d{2})\\b`, "i"),
    read: (m) => [+m[4]!, MONTHS.indexOf(m[1]!.toLowerCase()) + 1, +m[2]!],
  },
  {
    pattern: new RegExp(`\\b(\\d{1,2})\\s+${MONTH},?\\s+(20\\d{2})\\b`, "i"),
    read: (m) => [+m[3]!, MONTHS.indexOf(m[2]!.toLowerCase()) + 1, +m[1]!],
  },
];

function findDate(text: string): { date: string; at: number; length: number } | null {
  for (const { pattern, read } of DATES) {
    const match = text.match(pattern);
    if (!match) continue;
    const [year, month, day] = read(match);
    const real = new Date(Date.UTC(year, month - 1, day));
    if (real.getUTCMonth() !== month - 1 || real.getUTCDate() !== day) continue;
    return { date: real.toISOString().slice(0, 10), at: match.index!, length: match[0].length };
  }
  return null;
}

const DISTANCES = new Set([25, 50, 75, 100, 200, 400, 500, 800, 1000, 1500, 1650]);
/** "100 Y Free", "100 Yard Freestyle", "200 IM SCY", "50 FR LCM", "100 LCM Back" */
const EVENT =
  /(?:^|[^\d:.])(\d{2,4})\s*(?:(y|yd|yds|yards?|m|meters?|metres?|s|l|scy|scm|lcm)\.?\s+)?(free(?:style)?|back(?:stroke)?|breast(?:stroke)?|(?:butter)?fly|i\.?m\.?|(?:individual\s+)?medley|fr|bk|br|fl)(?![a-z])(?:\s*\(?(scy|scm|lcm|yards?|meters?)\)?(?![a-z]))?/i;

function findEvent(text: string): { distance: number; stroke: Stroke; course: Course | null; meters: boolean; at: number; length: number } | null {
  const match = text.match(EVENT);
  if (!match || /relay/i.test(text)) return null;
  const distance = Number(match[1]);
  const stroke = strokeFromText(match[3]!.replace(/\./g, ""));
  if (!DISTANCES.has(distance) || !stroke) return null;
  const mark = (match[2] ?? match[4] ?? "").toUpperCase();
  const at = match.index! + (match[0].match(/^\D/) ? 1 : 0);
  return { distance, stroke, course: readCourse(mark), meters: /^M/.test(mark), at, length: match.index! + match[0].length - at };
}

/** Null when it isn't said, or says only "meters", which could be either pool. */
function readCourse(mark: string): Course | null {
  const upper = mark.trim().toUpperCase();
  if (/^(Y|YDS?|YARDS?|SCY)$/.test(upper)) return "SCY";
  if (/^(L|LCM|LC|LONG COURSE( METERS)?)$/.test(upper)) return "LCM";
  if (/^(S|SCM|SHORT COURSE METERS)$/.test(upper)) return "SCM";
  return null;
}

const TIME = /(?<![\d:.+\-–−])x?((?:\d{1,2}:)?\d{1,2}\.\d{2})([YSL])?r?(?![\d:%])/gi;
const CHANGE = /[+\-–−]\s?\d{1,2}(?::\d{2})?\.\d+\s?%?|\(?\d+\.\d+%\)?/g;
const NO_TIME = /\b(NT|NS|DQ|SCR|DNF|DNS|DFS)\b/;
const MEET_WORD =
  /\b(meets?|invit\w*|champ\w*|classic|open|splash|duel|dual|trials?|cup|festival|finals?|qualifiers?|sectionals?|zones?|regionals?|states?|conference|league|jamboree|kickoff|series|time\s?trial|last chance|bb|jo|jos|junior olympics|vs\.?)\b/i;
const NOT_A_NAME = /\b(prelims?|finals?|semis?|swim ?-?off|time|event|course|date|splits?|rank|place|seed|age|team|club|swim|swimming|aquatics?|girls?|boys?|women|men|mixed|heat|lane|points?|results?|personal|best|times|improvement|fina|power|index|standard|yards?|meters?|short|long|freestyle|backstroke|breaststroke|butterfly|medley|relay|a{1,4}|bb?)\b/i;

function looksLikeName(text: string): boolean {
  if (/^[\p{L}'’.\- ]{2,40},\s*[\p{L}'’.\- ]{1,40}$/u.test(text)) return !NOT_A_NAME.test(text) && !MEET_WORD.test(text);
  const words = text.split(/\s+/);
  return (
    words.length >= 2 && words.length <= 4 &&
    words.every((w) => /^\p{Lu}[\p{L}'’.\-]*$/u.test(w)) &&
    !NOT_A_NAME.test(text) && !MEET_WORD.test(text)
  );
}

function hasTableHeadings(text: string): boolean {
  const first = text.split(/\r?\n/).find((line) => line.trim() && !line.trim().startsWith("#")) ?? "";
  const cells = first.toLowerCase().split(/[,;\t]/).map((c) => c.replace(/[^a-z]/g, ""));
  if (cells.length < 2) return false;
  const any = (...names: string[]) => names.some((n) => cells.includes(n));
  // Without a name column it goes to the paste reader, which can ask whose times they are.
  return any("time", "final", "finals", "finalstime", "finaltime", "result") && any("name", "swimmer", "athlete", "swimmername", "first", "firstname");
}

/**
 * Times copied from a page or typed into a sheet with no headings. Each line
 * is read for an event, a time, a date and whatever words are left. A line
 * with an event but no time is a heading for the lines under it, the way
 * Meet Mobile lays out a swimmer's meet; so is a line with just a meet or a name.
 */
function parsePasted(text: string): ParseReport {
  const swims: ParsedSwim[] = [];
  const warnings: string[] = [];
  let event: ReturnType<typeof findEvent> = null;
  let course: Course | null = null;
  let name = "";
  let meet = "";
  let date = "";
  let unread = 0;

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let rest = line;
    const cut = (at: number, length: number, mark: string) => (rest = `${rest.slice(0, at)}${mark}${rest.slice(at + length)}`);

    const day = findDate(rest);
    if (day) cut(day.at, day.length, "\t");
    // Relays aren't individual swims; skip the line and anything filed under it.
    if (/\brelay\b/i.test(rest)) {
      event = null;
      warnings.push(`Skipped a relay: "${line.slice(0, 60)}"`);
      continue;
    }
    const found = findEvent(rest);
    if (found) cut(found.at, found.length, "\t\u0001\t");
    rest = rest.replace(CHANGE, "\t");
    const times = [...rest.matchAll(TIME)].flatMap((m) => {
      const value = parseRaceTime(m[1]!);
      return value == null ? [] : [{ value, mark: m[2] ?? "" }];
    });
    const timeless = !times.length && NO_TIME.test(rest);
    rest = rest.replace(TIME, "\t").replace(NO_TIME, "\t");

    // What's left, piece by piece, and whether it came before the event.
    const eventAt = rest.indexOf("\u0001");
    let at = 0;
    let lineCourse: Course | null = null;
    let lineName = "";
    let lineMeet = "";
    let age: number | undefined;
    for (const piece of rest.split(/(\t|\s{2,}|\||;|·|•)/)) {
      const before = eventAt < 0 || at < eventAt;
      at += piece.length;
      const words = piece.replace(/\u0001/g, "").replace(/^[\s,.:()#–-]+|[\s,:()–-]+$/g, "").trim();
      if (!words) continue;
      const pool = readCourse(words);
      if (pool) lineCourse = pool;
      else if (/^\d+$/.test(words)) {
        if (before && Number(words) >= 5 && Number(words) <= 18 && lineName) age = Number(words);
      } else if (!lineName && looksLikeName(words) && (before || words.includes(","))) lineName = words;
      else if (!lineMeet && words.length > 2 && (MEET_WORD.test(words) || (!before && !/^\W*$/.test(words)))) {
        if (!/^(prelims?|finals?|semis?|timed finals?|time|event|date|meet|course)$/i.test(words)) lineMeet = words;
      }
    }

    // A row of nothing but times under a swim is its splits.
    if (times.length > 1 && !found && !lineName && !lineMeet && !day && swims.length && !swims[swims.length - 1]!.splits.length) {
      const last = swims[swims.length - 1]!;
      const values = times.map((t) => t.value);
      const total = values.reduce((a, b) => a + b, 0);
      if (Math.abs(total - last.timeInSeconds) < 0.06 || Math.abs(values[values.length - 1]! - last.timeInSeconds) < 0.06) {
        last.splits = parseSplitField(values.map((v) => v.toFixed(2)).join(" "), last.timeInSeconds, last.distance ?? 0);
        continue;
      }
    }

    if (!times.length) {
      if (timeless && (found ?? event)) {
        const what = found ?? event!;
        warnings.push(`Skipped a ${what.distance} ${what.stroke} with no time (${line.match(NO_TIME)![1]}).`);
        if (found) event = null;
      } else if (found) {
        event = found;
        course = found.course ?? lineCourse;
        if (day) date = day.date;
      } else {
        // A heading: a new meet drops the event it followed.
        if (lineMeet) {
          meet = lineMeet;
          date = day?.date ?? "";
          event = null;
        } else if (day) date = day.date;
        if (lineName) name = lineName;
        if (lineCourse) course = lineCourse;
      }
      continue;
    }

    const swum = found ?? event;
    if (!swum) {
      unread += 1;
      continue;
    }
    // Several times on a line: the first with its splits, or seed then final.
    let time = times[0]!;
    let splits: number[] = [];
    if (times.length > 1) {
      const others = times.slice(1).map((t) => t.value);
      const total = others.reduce((a, b) => a + b, 0);
      if (others.length > 1 && (Math.abs(total - time.value) < 0.06 || Math.abs(others[others.length - 1]! - time.value) < 0.06)) splits = others;
      else {
        time = times[times.length - 1]!;
        warnings.push(`Two times on one line, so the last one was used: "${line.slice(0, 60)}"`);
      }
    }
    const pool = swum.course ?? readCourse(time.mark) ?? lineCourse ?? course;
    const person = splitPersonName(lineName || name);
    // "Meters" alone is nearly always the long pool.
    const swimCourse = pool ?? (swum.meters ? "LCM" : "SCY");
    swims.push({
      ...person,
      isMinor: profileIsMinor({ age: age ?? null }),
      age,
      eventName: eventTitle(swum.distance, swum.stroke, swimCourse),
      distance: swum.distance,
      stroke: swum.stroke,
      course: swimCourse,
      ...(pool ? {} : { courseGuessed: true }),
      timeInSeconds: time.value,
      splits: splits.length ? parseSplitField(splits.map((v) => v.toFixed(2)).join(" "), time.value, swum.distance) : [],
      meetName: lineMeet || meet,
      date: day?.date ?? date,
    });
  }

  if (unread) warnings.push(`${unread} ${unread === 1 ? "line has" : "lines have"} a time but no event, so ${unread === 1 ? "it was" : "they were"} left out.`);
  return {
    format: "pasted",
    swims,
    warnings,
    errors: swims.length ? [] : ["No swims found. Each one needs an event and a time, like: 100 Free  58.42"],
  };
}

/** Same shape whatever it came from: real dates or none. */
function tidy(report: ParseReport): ParseReport {
  return { ...report, swims: report.swims.map((swim) => ({ ...swim, date: readDate(swim.date) })) };
}

export interface SwimCheck {
  /** Can't be used until fixed. */
  problems: string[];
  /** Worth a look, but usable. */
  notes: string[];
}

/** Check one parsed swim for the preview. */
export function checkSwim(swim: ParsedSwim, now = new Date()): SwimCheck {
  const problems: string[] = [];
  const notes: string[] = [];
  if (!swim.firstName && !swim.lastName) problems.push("Needs a name");
  if (!swim.distance) problems.push("No distance");
  else {
    // Faster than any human, or slower than a rest on every wall.
    if (swim.timeInSeconds < swim.distance * 0.2) problems.push("Too fast to be real");
    else if (swim.timeInSeconds < swim.distance * 0.41) notes.push("Very fast. Check the time.");
    else if (swim.timeInSeconds > swim.distance * 2.6) notes.push("Very slow. Check the time.");
    const expected = lengthsFor(swim.distance, swim.course);
    if (expected * poolLengthFor(swim.course) !== swim.distance) notes.push(`A ${swim.distance} doesn't fit a ${poolLengthFor(swim.course)} pool`);
    if (swim.course === "SCY" ? [400, 800, 1500].includes(swim.distance) && swim.stroke === "freestyle" : [500, 1000, 1650].includes(swim.distance)) {
      notes.push(`A ${swim.distance} is usually swum in ${swim.course === "SCY" ? "meters" : "yards"}. Check the course.`);
    }
  }
  if (swim.courseGuessed) notes.push(swim.course === "LCM" ? "Meters, but not which pool, so long course" : "Course not given, so yards");
  if (swim.date && Date.parse(swim.date) > now.getTime() + 86_400_000) problems.push("The date is in the future");
  if (!swim.date) notes.push("No date");
  return { problems, notes };
}

/** Change a swim's course in the preview, keeping its event name in step. */
export function withCourse(swim: ParsedSwim, value: string): ParsedSwim {
  const course = normalizeCourse(value, swim.course);
  return { ...swim, course, courseGuessed: undefined, eventName: eventTitle(swim.distance, swim.stroke, course) };
}
