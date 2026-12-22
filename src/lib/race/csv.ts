import {
  courseFromText,
  eventTitle,
  lengthsFor,
  normalizeCourse,
  parseEventDescription,
  parseRaceTime,
  poolLengthFor,
  strokeFromCode,
  strokeFromText,
} from "./events";
import { splitPersonName, profileIsMinor } from "./privacy";
import { parseSplitField } from "./timing";
import type { Course, ParseReport, ParsedSwim, Stroke } from "./types";

const HEADER_ALIASES: Record<string, string> = {
  lane: "lane",
  name: "name",
  swimmer: "name",
  athlete: "name",
  swimmername: "name",
  first: "first",
  firstname: "first",
  last: "last",
  lastname: "last",
  event: "event",
  eventname: "event",
  course: "course",
  stroke: "stroke",
  time: "time",
  final: "time",
  finals: "time",
  finalstime: "time",
  seed: "time",
  splits: "splits",
  split: "splits",
  date: "date",
  meet: "meet",
  meetname: "meet",
  age: "age",
  minor: "minor",
};

function normalizeHeader(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function detectDelimiter(headerLine: string): string {
  const commas = (headerLine.match(/,/g) ?? []).length;
  const tabs = (headerLine.match(/\t/g) ?? []).length;
  const semis = (headerLine.match(/;/g) ?? []).length;
  if (tabs > commas && tabs >= semis) return "\t";
  if (semis > commas) return ";";
  return ",";
}

/** Minimal CSV split that respects double quotes. */
export function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]!;
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    if (char === delimiter && !quoted) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

function looksLikeHeader(cells: string[]): boolean {
  const mapped = cells.map((cell) => HEADER_ALIASES[normalizeHeader(cell)]).filter(Boolean);
  return mapped.includes("name") || mapped.includes("time") || mapped.includes("first");
}

export function parseCsv(text: string): ParseReport {
  const warnings: string[] = [];
  const errors: string[] = [];
  const swims: ParsedSwim[] = [];
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));

  if (!lines.length) {
    return {
      format: "csv",
      swims: [],
      warnings,
      errors: ["Paste or upload a CSV with a header row and at least one swim."],
    };
  }

  const delimiter = detectDelimiter(lines[0]!);
  const headerCells = splitCsvLine(lines[0]!, delimiter);
  if (!looksLikeHeader(headerCells)) {
    return {
      format: "csv",
      swims: [],
      warnings,
      errors: [
        "The first row needs column names. Include name (or first and last) and time. Optional columns: lane, event, course, stroke, splits, meet, date, age.",
      ],
    };
  }

  const columns = headerCells.map(
    (cell) => HEADER_ALIASES[normalizeHeader(cell)] ?? ""
  );
  if (!columns.includes("time")) {
    errors.push("Add a time column (time, final, or finals).");
  }
  if (!columns.includes("name") && !(columns.includes("first") && columns.includes("last"))) {
    errors.push("Add a name column, or both first and last.");
  }
  if (errors.length) {
    return { format: "csv", swims, warnings, errors };
  }

  const seenLanes = new Set<number>();
  lines.slice(1).forEach((line, index) => {
    const rowNumber = index + 2;
    const cells = splitCsvLine(line, delimiter);
    const value = (key: string) => {
      const column = columns.indexOf(key);
      return column >= 0 ? (cells[column] ?? "").trim() : "";
    };
    const rawName = value("name");
    const named = rawName
      ? splitPersonName(rawName)
      : { firstName: value("first"), lastName: value("last") };
    if (!named.firstName && !named.lastName) {
      errors.push(`Row ${rowNumber}: missing swimmer name.`);
      return;
    }
    const time = parseRaceTime(value("time"));
    if (time == null) {
      errors.push(
        `Row ${rowNumber}: "${value("time") || "(blank)"}" is not a usable time. Use 58.42 or 1:02.15. NT, NS, and DQ are skipped.`
      );
      return;
    }
    const eventText = value("event");
    const parsedEvent = parseEventDescription(eventText);
    const stroke =
      strokeFromCode(value("stroke")) ??
      strokeFromText(value("stroke")) ??
      parsedEvent.stroke ??
      "freestyle";
    const course = value("course")
      ? normalizeCourse(value("course"), parsedEvent.course ?? courseFromText(eventText) ?? "SCY")
      : parsedEvent.course ?? courseFromText(eventText) ?? "SCY";
    const courseGuessed = !value("course") && !parsedEvent.course && !courseFromText(eventText);
    const distance = parsedEvent.distance;
    const totalDistance =
      distance && distance > 0
        ? distance
        : lengthsFor(100, course) * poolLengthFor(course);
    const laneNumber = value("lane") ? parseInt(value("lane"), 10) : NaN;
    let lane: number | undefined;
    if (value("lane")) {
      if (!Number.isFinite(laneNumber) || laneNumber < 1 || laneNumber > 10) {
        errors.push(`Row ${rowNumber}: lane "${value("lane")}" must be 1 through 10.`);
        return;
      }
      if (seenLanes.has(laneNumber)) {
        warnings.push(`Row ${rowNumber}: lane ${laneNumber} is used more than once. Both swims were kept.`);
      }
      seenLanes.add(laneNumber);
      lane = laneNumber;
    }
    const age = value("age") ? parseInt(value("age"), 10) : undefined;
    const minorFlag = value("minor").toLowerCase();
    const isMinor =
      minorFlag === "false" || minorFlag === "no" || minorFlag === "0"
        ? profileIsMinor({ isMinor: false, age: Number.isFinite(age) ? age : null })
        : profileIsMinor({
            isMinor: true,
            age: Number.isFinite(age) ? age : null,
          });
    const eventName =
      eventText ||
      eventTitle(distance, stroke as Stroke, course as Course);
    swims.push({
      firstName: named.firstName,
      lastName: named.lastName,
      isMinor,
      age: Number.isFinite(age) ? age : undefined,
      eventName,
      distance,
      stroke,
      course,
      ...(courseGuessed ? { courseGuessed } : {}),
      timeInSeconds: time,
      splits: parseSplitField(value("splits"), time, totalDistance),
      meetName: value("meet"),
      date: value("date"),
      lane,
    });
  });

  if (swims.length) {
    warnings.unshift(
      `Ready to import ${swims.length} swim${swims.length === 1 ? "" : "s"}.`
    );
  } else if (!errors.length) {
    errors.push("The file has a header but no swims.");
  }
  return { format: "csv", swims, warnings, errors };
}
