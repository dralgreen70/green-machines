import { poolLengthFor } from "./events";
import { isLaneLabel } from "./progression";
import { shareLabel } from "./privacy";
import { parseSplitField } from "./timing";
import type {
  Course,
  GhostMode,
  GhostSpec,
  LaneEntry,
  RaceModel,
  Stroke,
  Visibility,
} from "./types";

export interface ShareLane {
  lane: number;
  name: string;
  time: number;
  splits: number[];
  stroke: Stroke;
  course: Course;
  lengths: number;
  eventName: string;
  meet: string;
  date: string;
  minor: boolean;
  /** A date or "Current PB", when one swimmer fills several lanes. */
  label?: string;
}

export interface ShareGhost {
  mode: GhostMode;
  label: string;
  time: number;
  splits: number[];
  stroke: Stroke;
  course: Course;
  lengths: number;
  lane: number | null;
}

export interface ShareSetup {
  v: 1;
  event: string;
  course: Course;
  lanes: ShareLane[];
  ghosts: ShareGhost[];
  watermark: { enabled: boolean; text: string };
}

const STROKES: Stroke[] = [
  "freestyle",
  "backstroke",
  "breaststroke",
  "butterfly",
  "im",
];
const COURSES: Course[] = ["SCY", "SCM", "LCM"];
const MODES: GhostMode[] = ["past-self", "target", "cut", "swimmer"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asCourse(value: unknown, fallback: Course): Course {
  return COURSES.includes(value as Course) ? (value as Course) : fallback;
}

function asStroke(value: unknown): Stroke {
  return STROKES.includes(value as Stroke) ? (value as Stroke) : "freestyle";
}

function asNumber(value: unknown): number | null {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return null;
  return number;
}

export function shareFromModel(model: RaceModel): ShareSetup {
  const lanes: ShareLane[] = [];
  model.lanes.forEach((lane, index) => {
    if (lane.timeInSeconds == null || lane.timeInSeconds <= 0) return;
    lanes.push({
      lane: index + 1,
      name: shareLabel(lane.firstName, lane.lastName, {
        isMinor: lane.isMinor,
        visibility: lane.visibility,
      }),
      time: lane.timeInSeconds,
      splits: lane.splits.map((split) => split.splitTime),
      stroke: lane.stroke,
      course: lane.course,
      lengths: lane.lengths,
      eventName: lane.eventName,
      meet: lane.meetName,
      date: lane.date,
      minor: lane.isMinor !== false,
      ...(isLaneLabel(lane.label) ? { label: lane.label } : {}),
    });
  });
  return sanitizeShare({
    v: 1,
    event: model.heatName,
    course: model.course,
    lanes,
    ghosts: model.ghosts.map((ghost) => ({
      mode: ghost.mode,
      label: ghost.label,
      time: ghost.timeInSeconds,
      splits: ghost.splits.map((split) => split.splitTime),
      stroke: ghost.stroke,
      course: ghost.course,
      lengths: ghost.lengths,
      lane: ghost.laneIndex == null ? null : ghost.laneIndex + 1,
    })),
    watermark: model.watermark,
  }) as ShareSetup;
}

export function sanitizeShare(input: unknown): ShareSetup | { error: string } {
  if (!isRecord(input)) return { error: "Race link is missing a setup." };
  const event = typeof input.event === "string" && input.event.trim()
    ? input.event.trim().slice(0, 80)
    : "Swim";
  const course = asCourse(input.course, "SCY");
  if (!Array.isArray(input.lanes)) return { error: "Race link has no lanes." };
  if (input.lanes.length > 10) return { error: "A race link can carry at most 10 lanes." };

  const lanes: ShareLane[] = [];
  for (const raw of input.lanes) {
    if (!isRecord(raw)) continue;
    const time = asNumber(raw.time);
    if (time == null || time <= 0 || time > 60 * 60) continue;
    const laneNumber = asNumber(raw.lane);
    const lane = laneNumber == null ? lanes.length + 1 : Math.round(laneNumber);
    if (lane < 1 || lane > 10) continue;
    const first = typeof raw.firstName === "string" ? raw.firstName : "";
    const last = typeof raw.lastName === "string" ? raw.lastName : "";
    const provided = typeof raw.name === "string" ? raw.name.trim() : "";
    const minor = raw.minor !== false && raw.isMinor !== false;
    const visibility = raw.visibility === "public" ? "public" : "private";
    const name =
      first || last
        ? shareLabel(first, last, {
            isMinor: minor,
            visibility: visibility as Visibility,
          })
        : provided.slice(0, 40) || "Swimmer";
    const lengths = asNumber(raw.lengths);
    const splitValues = Array.isArray(raw.splits)
      ? raw.splits
          .map((value) => asNumber(value))
          .filter((value): value is number => value != null && value > 0)
          .slice(0, 80)
      : [];
    lanes.push({
      lane,
      name,
      time: Math.round(time * 100) / 100,
      splits: splitValues,
      stroke: asStroke(raw.stroke),
      course: asCourse(raw.course, course),
      lengths: lengths && lengths > 0 ? Math.min(80, Math.round(lengths)) : 1,
      eventName: typeof raw.eventName === "string" ? raw.eventName.slice(0, 80) : event,
      meet: typeof raw.meet === "string" ? raw.meet.slice(0, 80) : "",
      date: typeof raw.date === "string" ? raw.date.slice(0, 32) : "",
      minor,
      ...(isLaneLabel(raw.label) ? { label: raw.label } : {}),
    });
  }

  const ghosts: ShareGhost[] = [];
  if (Array.isArray(input.ghosts)) {
    for (const raw of input.ghosts.slice(0, 12)) {
      if (!isRecord(raw)) continue;
      const time = asNumber(raw.time);
      if (time == null || time <= 0 || time > 60 * 60) continue;
      const mode = MODES.includes(raw.mode as GhostMode)
        ? (raw.mode as GhostMode)
        : "target";
      const laneNumber = asNumber(raw.lane);
      ghosts.push({
        mode,
        label: typeof raw.label === "string" && raw.label.trim()
          ? raw.label.trim().slice(0, 40)
          : "Ghost",
        time: Math.round(time * 100) / 100,
        splits: Array.isArray(raw.splits)
          ? raw.splits
              .map((value) => asNumber(value))
              .filter((value): value is number => value != null && value > 0)
              .slice(0, 80)
          : [],
        stroke: asStroke(raw.stroke),
        course: asCourse(raw.course, course),
        lengths: Math.max(1, Math.min(80, Math.round(asNumber(raw.lengths) ?? 1))),
        lane:
          mode === "cut" || laneNumber == null
            ? null
            : Math.min(10, Math.max(1, Math.round(laneNumber))),
      });
    }
  }

  const watermarkRaw = isRecord(input.watermark) ? input.watermark : {};
  return {
    v: 1,
    event,
    course,
    lanes,
    ghosts,
    watermark: {
      enabled: watermarkRaw.enabled !== false,
      text:
        typeof watermarkRaw.text === "string" && watermarkRaw.text.trim()
          ? watermarkRaw.text.trim().slice(0, 40)
          : "LaneReel",
    },
  };
}

export function encodeShare(setup: ShareSetup): string {
  const safe = sanitizeShare(setup);
  if ("error" in safe) throw new Error(safe.error);
  const bytes = new TextEncoder().encode(JSON.stringify(safe));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function decodeShare(value: string): ShareSetup | { error: string } {
  try {
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > 20000) return { error: "This race link is empty or too long." };
    const pad = trimmed.length % 4 === 0 ? "" : "=".repeat(4 - (trimmed.length % 4));
    const binary = atob(trimmed.replace(/-/g, "+").replace(/_/g, "/") + pad);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return sanitizeShare(parsed);
  } catch {
    return { error: "This race link could not be read." };
  }
}

export function applyShareToLane(base: LaneEntry, shared: ShareLane): LaneEntry {
  const parts = shared.name.split(" ");
  const firstName = parts.slice(0, -1).join(" ") || shared.name;
  const lastToken = parts.length > 1 ? parts[parts.length - 1]! : "";
  const lastName = lastToken.endsWith(".") ? lastToken.slice(0, -1) : lastToken;
  const totalDistance = shared.lengths * poolLengthFor(shared.course);
  return {
    ...base,
    query: shared.name,
    firstName,
    lastName,
    isMinor: shared.minor,
    visibility: "private",
    eventName: shared.eventName,
    course: shared.course,
    stroke: shared.stroke,
    timeId: null,
    timeInSeconds: shared.time,
    lengths: shared.lengths,
    splits: parseSplitField(shared.splits.join(" "), shared.time, totalDistance),
    splitsText: shared.splits.map((split) => split.toFixed(2)).join(", "),
    meetName: shared.meet,
    date: shared.date,
    swimmerId: null,
    history: [],
    label: shared.label,
  };
}

export function ghostFromShare(shared: ShareGhost): GhostSpec {
  const totalDistance = shared.lengths * poolLengthFor(shared.course);
  return {
    id: `share-${shared.mode}-${shared.lane ?? "cut"}-${shared.time}`,
    mode: shared.mode,
    label: shared.label,
    timeInSeconds: shared.time,
    splits: parseSplitField(shared.splits.join(" "), shared.time, totalDistance),
    lengths: shared.lengths,
    stroke: shared.stroke,
    course: shared.course,
    laneIndex: shared.lane == null ? null : shared.lane - 1,
    color: "#e2e8f0",
  };
}
