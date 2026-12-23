import {
  eventTitle,
  lengthsFor,
  normalizeCourse,
  parseEventDescription,
  parseRaceTime,
  poolLengthFor,
  strokeFromCode,
  strokeFromText,
  strokeLabel,
} from "./events";
import { profileIsMinor, splitPersonName } from "./privacy";
import { parseSplitField, splitsFromCumulative, splitsFromIntervals } from "./timing";
import type { Course, ParseReport, ParsedSwim, Split, Stroke } from "./types";

/**
 * SDIF version 3 field positions are 1-indexed start/length, from the
 * 28 April 1998 USA Swimming specification. Hy-Tek CL2 uses the same record
 * codes. D0 is an individual swim. G0 is splits. E0 is a relay.
 * HY3 is Hy-Tek's later export: D1 swimmer, E1 entry, E2 result, G1 splits.
 */

type Format = ParseReport["format"];

function linesOf(text: string): string[] {
  return text.replace(/^\uFEFF/, "").split(/\r?\n/);
}

function codeOf(line: string): string {
  return line.slice(0, 2).toUpperCase();
}

function field(line: string, start: number, length: number): string {
  return line.substring(start - 1, start - 1 + length);
}

function sdifDate(value: string): string {
  const raw = value.trim();
  if (!/^\d{8}$/.test(raw) || raw === "00000000") return "";
  const month = raw.slice(0, 2);
  const day = raw.slice(2, 4);
  const year = raw.slice(4);
  if (month === "00" || day === "00") return "";
  return `${year}-${month}-${day}`;
}

function ageFromSdif(dob: string, ageField: string, now = new Date()): number | undefined {
  const explicit = parseInt(ageField.trim(), 10);
  if (Number.isFinite(explicit) && explicit > 0 && explicit < 100) return explicit;
  const iso = sdifDate(dob);
  if (!iso) return undefined;
  const birth = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(birth.getTime())) return undefined;
  let years = now.getFullYear() - birth.getFullYear();
  const month = now.getMonth() - birth.getMonth();
  if (month < 0 || (month === 0 && now.getDate() < birth.getDate())) years -= 1;
  return years >= 0 ? years : undefined;
}

function readTime(raw: string): { time: number | null; code: string | null } {
  const trimmed = raw.trim().toUpperCase();
  if (!trimmed) return { time: null, code: null };
  // Meet Manager writes the course on the code too: "DQY", "NSY", "SCRL".
  const bare = trimmed.replace(/[YSL]$/, "");
  if (["NT", "NS", "DQ", "SCR", "DNF", "DNS"].includes(bare)) {
    return { time: null, code: bare };
  }
  return { time: parseRaceTime(trimmed), code: null };
}

export function detectFormat(text: string, filename: string): Format {
  const ext = filename.toLowerCase();
  if (ext.endsWith(".hy3")) return "hy3";
  if (ext.endsWith(".cl2") || ext.endsWith(".sd3")) return "sdif";
  let hy3 = 0;
  let sdif = 0;
  for (const line of linesOf(text)) {
    const code = codeOf(line.trim());
    if (["A1", "D1", "E1", "E2", "G1", "H1"].includes(code)) hy3 += 1;
    if (["A0", "D0", "G0", "E0", "Z0"].includes(code)) sdif += 1;
  }
  if (hy3 > sdif && hy3 > 0) return "hy3";
  if (sdif > 0) return "sdif";
  if (/event\s+\d+/i.test(text) && /[A-Za-z][^,\n]{0,40},\s*[A-Za-z]/.test(text)) {
    return "meet-manager";
  }
  if (/,/.test(text) && /time|name|swimmer/i.test(text.split(/\r?\n/)[0] ?? "")) {
    return "unknown";
  }
  return "unknown";
}

function emptyReport(format: Format, errors: string[], warnings: string[] = []): ParseReport {
  return { format, swims: [], warnings, errors };
}

function withSummary(report: ParseReport, label: string): ParseReport {
  if (report.swims.length) {
    report.warnings.unshift(
      `Parsed ${report.swims.length} swim${report.swims.length === 1 ? "" : "s"} from ${label}.`
    );
  } else if (!report.errors.length) {
    report.errors.push(`No individual results with a usable time were found in this ${label} file.`);
  }
  return report;
}

function norm(name: string): string {
  return name.toUpperCase().replace(/\s+/g, " ").trim();
}

export function parseHyTek(text: string, filename = ""): ParseReport {
  const trimmed = text.trim();
  if (!trimmed) {
    return emptyReport("unknown", [
      "Paste Hy-Tek results or upload a .hy3, .cl2, or .sd3 file.",
    ]);
  }
  const format = detectFormat(trimmed, filename);
  if (format === "sdif") return withSummary(parseSdif(trimmed), "SDIF / Hy-Tek CL2");
  if (format === "hy3") return withSummary(parseHy3(trimmed), "Hy-Tek HY3");
  if (format === "meet-manager") {
    return withSummary(parseMeetManager(trimmed), "Meet Manager results");
  }
  if (/,/.test(trimmed) && /time|name|swimmer/i.test(trimmed.split(/\r?\n/)[0] ?? "")) {
    return emptyReport("unknown", [
      "This looks like a CSV. Switch to the CSV tab to import it.",
    ]);
  }
  return emptyReport("unknown", [
    "Could not tell what kind of file this is. Use a Hy-Tek .hy3 or .cl2/.sd3 export, or paste Meet Manager results that start with an Event line.",
  ]);
}

function parseSdif(text: string): ParseReport {
  const warnings: string[] = [];
  const errors: string[] = [];
  const swims: ParsedSwim[] = [];
  let meetName = "";
  let relays = 0;
  let team: Team = {};
  // Splits follow the individual result they belong to. A DQ/NS has no swim
  // row, and its G0 must not overwrite the previous swim's splits.
  let acceptSplits = false;

  for (const rawLine of linesOf(text)) {
    const line = rawLine.replace(/\r$/, "");
    if (!line.trim()) continue;
    const data = line.length > 160 ? line.slice(0, 160) : line.padEnd(160, " ");
    const code = codeOf(data);
    if (code === "A0") continue;
    if (code === "B1") {
      meetName = field(data, 12, 30).trim() || meetName;
      continue;
    }
    if (code === "C1") {
      // Two letters of LSC, then the team's own code.
      team = teamOf(field(data, 12, 6).slice(2), field(data, 18, 30));
      continue;
    }
    if (code === "E0") {
      relays += 1;
      continue;
    }
    if (code === "D0") {
      const swim = readD0(data, meetName, warnings);
      acceptSplits = Boolean(swim);
      if (swim) swims.push({ ...swim, ...team });
      continue;
    }
    if (code === "G0") {
      if (!acceptSplits) continue;
      attachG0(data, swims, warnings);
    }
  }

  if (relays > 0) {
    warnings.push(
      `Skipped ${relays} relay record${relays === 1 ? "" : "s"}. This studio races individual swims.`
    );
  }
  if (!swims.length && !warnings.some((item) => item.startsWith("Skipped"))) {
    errors.push("No D0 individual event records with a usable time were found.");
  }
  return { format: "sdif", swims, warnings, errors };
}

function readD0(line: string, meetName: string, warnings: string[]): ParsedSwim | null {
  const name = field(line, 12, 28).trim();
  const person = splitPersonName(name || "Unknown");
  const distance = parseInt(field(line, 68, 4).trim(), 10);
  const strokeCode = field(line, 72, 1).trim();
  const stroke = strokeFromCode(strokeCode);
  if (!stroke || strokeCode === "6" || strokeCode === "7" || !Number.isFinite(distance)) {
    warnings.push(
      `Skipped ${name || "a swim"} because stroke "${strokeCode || "?"}" / distance "${field(line, 68, 4).trim() || "?"}" is not an individual swimming event.`
    );
    return null;
  }
  // Seed is an entry time, not a result. A DQ/NS whose only number is the
  // seed must not become a swim.
  const slots = [
    { label: "finals", time: field(line, 116, 8), course: field(line, 124, 1), lane: field(line, 131, 2) },
    { label: "prelims", time: field(line, 98, 8), course: field(line, 106, 1), lane: field(line, 127, 2) },
    { label: "swim-off", time: field(line, 107, 8), course: field(line, 115, 1), lane: field(line, 127, 2) },
  ];
  let chosen: { label: string; time: number; course: string; lane: string } | null = null;
  let status: string | null = null;
  for (const slot of slots) {
    const read = readTime(slot.time);
    if (read.code) {
      status = status ?? read.code;
      continue;
    }
    if (read.time != null && slot.course.trim().toUpperCase() !== "X") {
      chosen = { label: slot.label, time: read.time, course: slot.course, lane: slot.lane };
      break;
    }
    if (slot.course.trim().toUpperCase() === "X") status = status ?? "DQ";
  }
  if (!chosen) {
    warnings.push(
      `Skipped ${name || "a swimmer"} (${status ?? "no time"}) in the ${distance} ${strokeLabel(stroke)}.`
    );
    return null;
  }
  if (chosen.label !== "finals") {
    warnings.push(`Used the ${chosen.label} time for ${name || "a swimmer"} because finals was empty or a non-time.`);
  }
  const course = normalizeCourse(chosen.course, "SCY");
  const dob = field(line, 56, 8);
  const age = ageFromSdif(dob, field(line, 64, 2));
  const laneNumber = parseInt(chosen.lane.trim(), 10);
  return {
    firstName: person.firstName,
    lastName: person.lastName,
    isMinor: profileIsMinor({ age: age ?? null, dateOfBirth: sdifDate(dob) || null }),
    age,
    eventName: eventTitle(distance, stroke, course),
    distance,
    stroke,
    course,
    timeInSeconds: chosen.time,
    splits: [],
    meetName,
    date: sdifDate(field(line, 81, 8)),
    lane: Number.isFinite(laneNumber) && laneNumber >= 1 && laneNumber <= 10 ? laneNumber : undefined,
  };
}

function attachG0(line: string, swims: ParsedSwim[], warnings: string[]): void {
  const name = field(line, 16, 28).trim();
  const sequence = parseInt(field(line, 56, 1).trim() || "1", 10);
  const splitDistance = parseInt(field(line, 59, 4).trim(), 10);
  const kind = field(line, 63, 1).trim().toUpperCase() === "I" ? "I" : "C";
  const times: number[] = [];
  for (let start = 64; start <= 136; start += 8) {
    const read = readTime(field(line, start, 8));
    if (read.time != null) times.push(read.time);
  }
  if (!times.length) return;
  const target = [...swims].reverse().find((swim) => {
    const lastFirst = norm(`${swim.lastName}, ${swim.firstName}`);
    const firstLast = norm(`${swim.firstName} ${swim.lastName}`);
    const wanted = norm(name);
    return (
      wanted === lastFirst ||
      wanted === firstLast ||
      wanted.startsWith(`${lastFirst} `) ||
      lastFirst.startsWith(wanted)
    );
  });
  if (!target) {
    warnings.push(`Splits for ${name || "a swimmer"} did not match an individual result.`);
    return;
  }
  const distance =
    Number.isFinite(splitDistance) && splitDistance > 0
      ? splitDistance
      : target.distance && times.length
        ? target.distance / times.length
        : 0;
  const parsed =
    kind === "I" ? splitsFromIntervals(times, distance) : splitsFromCumulative(times, distance);
  if (sequence > 1 && target.splits.length) {
    if (kind === "C") {
      const combined = [
        ...target.splits.map((split) => split.cumulativeSplitTime),
        ...times,
      ];
      target.splits = splitsFromCumulative(combined, distance);
      return;
    }
    const offset = target.splits[target.splits.length - 1]!.cumulativeSplitTime;
    const baseDistance = target.splits[target.splits.length - 1]!.distance;
    const more: Split[] = parsed.map((split) => ({
      ...split,
      distance: baseDistance + split.distance,
      cumulativeSplitTime: Math.round((offset + split.cumulativeSplitTime) * 100) / 100,
    }));
    target.splits = [...target.splits, ...more];
    return;
  }
  target.splits = parsed;
}

/**
 * Meet Manager HY3 result: the finish time and course sit at the front of E2
 * (`E2F   59.03Y` or `E2F  348.24Y`), a status letter may follow (`YQ` DQ,
 * `YR` no swim), and the swim date is MMDDYYYY near column 88. Backup times
 * later on the line are not the result. Older hand-written fixtures put the
 * event and one time on the E2 line instead; those fall through to lastHy3Time.
 */
function readRealHy3Result(line: string): { time: number | null; course: Course; code: string; date: string } | null {
  const match = line.match(/^E2.\s*(\d{1,4}:\d{2}\.\d{2}|\d{1,4}\.\d{2})([YSLySl])([A-Za-z0-9]*)/);
  if (!match) return null;
  return {
    time: parseRaceTime(match[1]!),
    course: normalizeCourse(match[2], "SCY"),
    code: (match[3] ?? "").toUpperCase(),
    date: hy3ResultDate(line),
  };
}

function hy3ResultDate(line: string): string {
  const match = line.slice(80, 110).match(/(\d{2})(\d{2})(20\d{2})/);
  if (!match) return "";
  const month = Number(match[1]);
  const day = Number(match[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return "";
  return `${match[3]}-${match[1]}-${match[2]}`;
}

interface Team {
  team?: string;
  teamName?: string;
}

function teamOf(code: string, name: string): Team {
  const team = code.trim();
  const teamName = name.trim();
  return { ...(team && { team }), ...(teamName && { teamName }) };
}

function hy3MeetName(line: string): string {
  const body = line.slice(2, 128);
  // The meet name is a 45-character field. A long name sits against the
  // facility with no space ("Meet" + "Miwok"), so a double-space split would
  // keep the facility. The field width does not.
  const field = body.slice(0, 45).trim();
  const wide = body.split(/\s{2,}/)[0]?.trim() ?? "";
  if (field && wide.startsWith(field) && wide.length > field.length + 2) return field;
  return wide || field;
}

function parseHy3(text: string): ParseReport {
  const warnings: string[] = [];
  const errors: string[] = [];
  const swims: ParsedSwim[] = [];
  let meetName = "";
  let relays = 0;
  let current:
    | {
        firstName: string;
        lastName: string;
        age?: number;
        dob: string;
        isMinor: boolean;
      }
    | null = null;
  let team: Team = {};
  let pendingEvent: { distance: number; stroke: Stroke; course: Course } | null = null;
  // G1/H1 belong to the E2 just read. A rejected DQ must not donate its
  // splits to the previous swim, or pop that swim when the DQ reason arrives.
  let splitsOpen = false;

  for (const rawLine of linesOf(text)) {
    if (codeOf(rawLine) !== "B1") continue;
    const name = hy3MeetName(rawLine.replace(/\r$/, ""));
    if (name) meetName = name;
  }

  for (const rawLine of linesOf(text)) {
    const line = rawLine.replace(/\r$/, "");
    if (line.trim().length < 2) continue;
    const code = codeOf(line);
    if (code === "B1") {
      meetName = hy3MeetName(line) || meetName;
      continue;
    }
    if (code === "C1") {
      team = teamOf(line.slice(2, 7), line.slice(7, 37));
      continue;
    }
    if (code === "D1") {
      current = readHy3Swimmer(line);
      pendingEvent = null;
      splitsOpen = false;
      continue;
    }
    if (code === "F1" || code === "F2" || code === "F3") {
      relays += 1;
      continue;
    }
    if (code === "E1") {
      pendingEvent = readHy3Event(line);
      continue;
    }
    if (code === "E2") {
      if (!current) {
        warnings.push("Found a result record before any swimmer record.");
        splitsOpen = false;
        continue;
      }
      const event = readHy3Event(line) ?? pendingEvent;
      const real = readRealHy3Result(line);
      const who = `${current.firstName} ${current.lastName}`.trim();
      if (real) {
        const scratched = real.time == null || real.code.includes("Q") || real.code.startsWith("R");
        if (scratched || !event) {
          splitsOpen = false;
          if (!scratched) {
            warnings.push(`Result for ${who} had no readable event. Expected a distance and stroke like 100A.`);
          }
          continue;
        }
        swims.push({
          firstName: current.firstName,
          lastName: current.lastName,
          isMinor: current.isMinor,
          age: current.age,
          ...team,
          eventName: eventTitle(event.distance, event.stroke, real.course),
          distance: event.distance,
          stroke: event.stroke,
          course: real.course,
          timeInSeconds: real.time!,
          splits: [],
          meetName,
          date: real.date,
        });
        pendingEvent = event;
        splitsOpen = true;
        continue;
      }
      const time = lastHy3Time(line);
      if (!event || time == null) {
        splitsOpen = false;
        warnings.push(
          `Result for ${who} had no readable time. Expected a time like 58.42 or 1:02.15.`
        );
        continue;
      }
      swims.push({
        firstName: current.firstName,
        lastName: current.lastName,
        isMinor: current.isMinor,
        age: current.age,
        ...team,
        eventName: eventTitle(event.distance, event.stroke, event.course),
        distance: event.distance,
        stroke: event.stroke,
        course: event.course,
        timeInSeconds: time,
        splits: [],
        meetName,
        date: "",
      });
      pendingEvent = event;
      splitsOpen = true;
      continue;
    }
    if (code === "G1") {
      if (!splitsOpen) continue;
      const times = hy3Times(line);
      const latest = swims[swims.length - 1];
      if (!latest || !times.length) continue;
      const increasing = times.every((value, index) => index === 0 || value > times[index - 1]!);
      const splitDistance =
        latest.distance && times.length ? latest.distance / times.length : 25;
      latest.splits =
        increasing && Math.abs(times[times.length - 1]! - latest.timeInSeconds) < 0.051
          ? splitsFromCumulative(times, splitDistance)
          : splitsFromIntervals(times, splitDistance);
      continue;
    }
    if (code === "H1") {
      if (!splitsOpen) continue;
      const removed = swims.pop();
      splitsOpen = false;
      if (removed) {
        warnings.push(
          `Skipped ${removed.firstName} ${removed.lastName} (${removed.eventName}) because the file marked it DQ.`
        );
      }
    }
  }

  if (relays > 0) {
    warnings.push(`Skipped ${relays} relay record${relays === 1 ? "" : "s"}.`);
  }
  if (!swims.length) {
    errors.push("No E2 individual results with a readable time were found.");
  }
  return { format: "hy3", swims, warnings, errors };
}

function readHy3Swimmer(line: string): {
  firstName: string;
  lastName: string;
  age?: number;
  dob: string;
  isMinor: boolean;
} {
  const padded = line.padEnd(128, " ");
  const lastName = padded.slice(8, 28).trim();
  const firstName = padded.slice(28, 48).trim();
  const dob = sdifDate(padded.slice(88, 96));
  const age = parseInt(padded.slice(96, 99).trim(), 10);
  const knownAge = Number.isFinite(age) && age > 0 ? age : undefined;
  return {
    firstName,
    lastName,
    age: knownAge,
    dob,
    isMinor: profileIsMinor({
      age: knownAge ?? null,
      dateOfBirth: dob || null,
    }),
  };
}

function readHy3Event(
  line: string
): { distance: number; stroke: Stroke; course: Course } | null {
  const match = line.match(/(\d{2,4})\s*([A-Ea-e])\b/);
  if (!match) return null;
  const distance = parseInt(match[1]!, 10);
  const stroke = strokeFromCode(match[2]!);
  if (!stroke || !Number.isFinite(distance)) return null;
  const courseMatch = line.match(/\d+\.\d{2}\s*([YSLySl])/);
  const course = normalizeCourse(courseMatch?.[1] ?? "Y", "SCY");
  return { distance, stroke, course };
}

function hy3Times(line: string): number[] {
  const matches = line.match(/\d+:\d{2}\.\d{2}|\d+\.\d{2}/g) ?? [];
  return matches
    .map((token) => parseRaceTime(token))
    .filter((value): value is number => value != null && value > 0);
}

function lastHy3Time(line: string): number | null {
  const times = hy3Times(line);
  if (!times.length) return null;
  return times[times.length - 1]!;
}

function parseMeetManager(text: string): ParseReport {
  const warnings: string[] = [];
  const errors: string[] = [];
  const swims: ParsedSwim[] = [];
  let eventName = "";
  let distance: number | null = null;
  let stroke: Stroke = "freestyle";
  let course: Course = "SCY";
  let meetName = "";

  const content = linesOf(text);
  for (let index = 0; index < content.length; index += 1) {
    const line = content[index]!.replace(/\s+$/, "");
    const trimmed = line.trim();
    if (!trimmed) continue;
    const eventMatch = trimmed.match(/^Event\s+\d+\s+(.+)$/i);
    if (eventMatch) {
      eventName = eventMatch[1]!.trim();
      const parsed = parseEventDescription(eventName);
      distance = parsed.distance;
      stroke = parsed.stroke ?? strokeFromText(eventName) ?? "freestyle";
      course = parsed.course ?? "SCY";
      continue;
    }
    if (/^={3,}/.test(trimmed) || /^name\b/i.test(trimmed) || /^licensed to/i.test(trimmed)) {
      continue;
    }
    if (!meetName && /meet|invite|championship|classic/i.test(trimmed) && !trimmed.includes(",")) {
      meetName = trimmed;
      continue;
    }
    const result = parseMeetResultLine(trimmed);
    if (result) {
      if (result.code) {
        warnings.push(
          `Skipped ${result.name} (${result.code}) in ${eventName || "the current event"}.`
        );
        continue;
      }
      if (result.time == null) continue;
      const person = splitPersonName(result.name);
      const totalDistance = distance && distance > 0 ? distance : lengthsFor(100, course) * poolLengthFor(course);
      const next = content[index + 1]?.trim() ?? "";
      const splitLine = /^(\d+:\d{2}\.\d{2}|\d+\.\d{2})(\s+(\d+:\d{2}\.\d{2}|\d+\.\d{2}))+\s*$/.test(next)
        ? next
        : "";
      const splitValues = splitLine
        ? (splitLine.match(/\d+:\d{2}\.\d{2}|\d+\.\d{2}/g) ?? [])
            .map((token) => parseRaceTime(token))
            .filter((value): value is number => value != null)
        : [];
      swims.push({
        firstName: person.firstName,
        lastName: person.lastName,
        isMinor: profileIsMinor({ age: result.age ?? null }),
        age: result.age,
        eventName: eventName || eventTitle(distance, stroke, course),
        distance,
        stroke,
        course,
        timeInSeconds: result.time,
        splits: splitValues.length
          ? parseSplitField(splitValues.join(" "), result.time, totalDistance)
          : [],
        meetName,
        date: "",
        lane: undefined,
      });
      if (splitLine) index += 1;
      continue;
    }
  }

  if (!swims.length) {
    errors.push(
      "No placed results were found. Paste the Meet Manager results, including the Event line and the name, age, team, and time rows."
    );
  }
  return { format: "meet-manager", swims, warnings, errors };
}

function parseMeetResultLine(line: string): {
  name: string;
  age?: number;
  time: number | null;
  code: string | null;
} | null {
  const timeMatch = line.match(
    /(?:^|\s)(NT|NS|DQ|SCR|DNF|DNS|\d+:\d{2}\.\d{2}|\d{1,2}\.\d{2})\s*$/i
  );
  if (!timeMatch || timeMatch.index == null) return null;
  const token = timeMatch[1]!.toUpperCase();
  const rest = line.slice(0, timeMatch.index).trim();
  const nameMatch = rest.match(/([A-Za-z][A-Za-z'`. -]*,\s*[A-Za-z][A-Za-z'`. -]*)/);
  if (!nameMatch || nameMatch.index == null) return null;
  const name = nameMatch[1]!.trim().replace(/\s+/g, " ");
  const after = rest.slice(nameMatch.index + nameMatch[1]!.length).trim();
  const ageMatch = after.match(/^(\d{1,2})\b/);
  const age = ageMatch ? parseInt(ageMatch[1]!, 10) : undefined;
  const special = ["NT", "NS", "DQ", "SCR", "DNF", "DNS"].includes(token);
  return {
    name,
    age,
    time: special ? null : parseRaceTime(token),
    code: special ? token : null,
  };
}
