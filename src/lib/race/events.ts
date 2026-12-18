import { parseTimeToSeconds } from "@/lib/utils";
import type { Course, Stroke } from "./types";

export function poolLengthFor(course: Course): number {
  return course === "LCM" ? 50 : 25;
}

export function lengthsFor(distance: number, course: Course): number {
  const pool = poolLengthFor(course);
  if (!Number.isFinite(distance) || distance <= 0) return 1;
  return Math.max(1, Math.round(distance / pool));
}

export function parseRaceTime(input: string): number | null {
  let raw = input.trim().toUpperCase();
  if (!raw) return null;
  raw = raw.replace(/^X/, "").replace(/\s*[YSL]$/, "").trim();
  if (["NT", "NS", "DQ", "SCR", "DNF", "DNS"].includes(raw)) return null;
  // 58.42, 1:02.15, or Hy-Tek total seconds (129.71 = 2:09.71, 348.24 = 5:48.24).
  // A bare 100 is a distance, not a time, so three-digit numbers need a decimal.
  const clock = /^(\d{1,3}):(\d{1,2})(\.\d{1,2})?$/;
  const short = /^(\d{1,2})(\.\d{1,2})?$/;
  const totalSeconds = /^(\d{3,4}\.\d{1,2})$/;
  if (!clock.test(raw) && !short.test(raw) && !totalSeconds.test(raw)) return null;
  const value = parseTimeToSeconds(raw);
  if (!Number.isFinite(value) || value <= 0 || value > 60 * 60) return null;
  return Math.round(value * 100) / 100;
}

export function normalizeCourse(
  value: string | null | undefined,
  fallback: Course = "SCY"
): Course {
  if (!value) return fallback;
  const upper = value.trim().toUpperCase();
  if (
    upper === "L" ||
    upper === "3" ||
    upper === "LCM" ||
    upper === "LC" ||
    upper.includes("LONG")
  ) {
    return "LCM";
  }
  if (
    upper === "S" ||
    upper === "1" ||
    upper === "SCM" ||
    upper.includes("SHORT COURSE M")
  ) {
    return "SCM";
  }
  if (
    upper === "Y" ||
    upper === "2" ||
    upper === "SCY" ||
    upper.includes("YARD")
  ) {
    return "SCY";
  }
  if (upper === "M" || upper.includes("METER")) return "LCM";
  return fallback;
}

export function courseFromText(text: string): Course | null {
  const upper = text.toUpperCase();
  if (/\bLCM\b|\bLONG COURSE\b|\bLC MET/.test(upper)) return "LCM";
  if (/\bSCM\b|\bSHORT COURSE MET/.test(upper)) return "SCM";
  if (/\bSCY\b|\bSHORT COURSE YARD|\bYARD/.test(upper)) return "SCY";
  if (/\bMETER/.test(upper)) return "LCM";
  return null;
}

export function strokeFromCode(code: string): Stroke | null {
  switch (code.trim().toUpperCase()) {
    case "1":
    case "A":
    case "FR":
    case "FREE":
    case "FREESTYLE":
      return "freestyle";
    case "2":
    case "B":
    case "BK":
    case "BACK":
    case "BACKSTROKE":
      return "backstroke";
    case "3":
    case "C":
    case "BR":
    case "BREAST":
    case "BREASTSTROKE":
      return "breaststroke";
    case "4":
    case "D":
    case "FL":
    case "FLY":
    case "BUTTERFLY":
      return "butterfly";
    case "5":
    case "E":
    case "IM":
    case "MEDLEY":
      return "im";
    default:
      return null;
  }
}

export function strokeFromText(text: string): Stroke | null {
  const upper = text.toUpperCase();
  if (/\bIM\b|\bI\.M\.\b|INDIVIDUAL MEDLEY|\bMEDLEY\b/.test(upper) && !/RELAY/.test(upper)) {
    return "im";
  }
  if (/\b(FREESTYLE|FREE|FR)\b/.test(upper)) return "freestyle";
  if (/\b(BACKSTROKE|BACK|BK)\b/.test(upper)) return "backstroke";
  if (/\b(BREASTSTROKE|BREAST|BR)\b/.test(upper)) return "breaststroke";
  if (/\b(BUTTERFLY|FLY|FL)\b/.test(upper)) return "butterfly";
  return null;
}

export function strokeLabel(stroke: Stroke): string {
  switch (stroke) {
    case "freestyle":
      return "Freestyle";
    case "backstroke":
      return "Backstroke";
    case "breaststroke":
      return "Breaststroke";
    case "butterfly":
      return "Butterfly";
    case "im":
      return "IM";
  }
}

export function eventTitle(
  distance: number | null,
  stroke: Stroke,
  course: Course
): string {
  const dist = distance && distance > 0 ? `${distance} ` : "";
  return `${dist}${strokeLabel(stroke)} ${course}`;
}

export function parseEventDescription(text: string): {
  distance: number | null;
  stroke: Stroke | null;
  course: Course | null;
} {
  const distanceMatch = text.match(/(\d{2,4})/);
  const distance = distanceMatch ? parseInt(distanceMatch[1]!, 10) : null;
  return {
    distance: distance && distance > 0 ? distance : null,
    stroke: strokeFromText(text),
    course: courseFromText(text),
  };
}

const IM_ORDER: Stroke[] = [
  "butterfly",
  "backstroke",
  "breaststroke",
  "freestyle",
];

/** Stroke the swimmer is actually swimming on this length. IM rotates by quarter. */
export function strokeForLength(
  stroke: Stroke,
  lengthIndex: number,
  lengths: number
): Stroke {
  if (stroke !== "im") return stroke;
  const safeLengths = Math.max(1, lengths);
  const quarter = safeLengths / 4;
  const index = Math.min(3, Math.floor(Math.max(0, lengthIndex) / quarter));
  return IM_ORDER[index]!;
}

export function turnStyle(stroke: Stroke): "flip" | "touch" {
  return stroke === "breaststroke" || stroke === "butterfly" ? "touch" : "flip";
}
