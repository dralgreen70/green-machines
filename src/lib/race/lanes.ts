import type { Course, LaneEntry, Stroke } from "./types";

export const NUM_LANES = 10;

export const LANE_COLORS = [
  "#ef4444",
  "#f97316",
  "#eab308",
  "#22c55e",
  "#06b6d4",
  "#3b82f6",
  "#8b5cf6",
  "#ec4899",
  "#f43f5e",
  "#14b8a6",
];

export function emptyLane(index: number, course: Course = "SCY"): LaneEntry {
  return {
    swimmerId: null,
    query: "",
    firstName: "",
    lastName: "",
    isMinor: true,
    visibility: "private",
    eventName: "",
    course,
    stroke: "freestyle" satisfies Stroke,
    timeId: null,
    timeInSeconds: null,
    lengths: 4,
    splits: [],
    splitsText: "",
    color: LANE_COLORS[index % LANE_COLORS.length]!,
    meetName: "",
    date: "",
    history: [],
  };
}

export function laneIsActive(lane: LaneEntry): boolean {
  return lane.timeInSeconds != null && lane.timeInSeconds > 0 && Boolean(lane.firstName || lane.query);
}
