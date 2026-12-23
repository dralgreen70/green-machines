export type Course = "SCY" | "SCM" | "LCM";

export type Stroke =
  | "freestyle"
  | "backstroke"
  | "breaststroke"
  | "butterfly"
  | "im";

export type Visibility = "private" | "team" | "public";

export type GhostMode = "past-self" | "target" | "cut" | "swimmer";

export interface Split {
  distance: number;
  splitTime: number;
  cumulativeSplitTime: number;
}

export interface HistorySwim {
  id: string;
  date: string;
  meetName: string;
  timeInSeconds: number;
  splits: Split[];
  eventName: string;
  course: Course;
  stroke: Stroke;
}

export interface LaneEntry {
  swimmerId: number | null;
  query: string;
  firstName: string;
  lastName: string;
  isMinor: boolean;
  visibility: Visibility;
  eventName: string;
  course: Course;
  stroke: Stroke;
  timeId: number | null;
  timeInSeconds: number | null;
  lengths: number;
  splits: Split[];
  splitsText: string;
  color: string;
  /** Shown in place of the name when one swimmer fills several lanes: "Oct 2024". */
  label?: string;
  meetName: string;
  date: string;
  history: HistorySwim[];
}

export interface GhostSpec {
  id: string;
  mode: GhostMode;
  label: string;
  timeInSeconds: number;
  splits: Split[];
  lengths: number;
  stroke: Stroke;
  course: Course;
  /** Lane the ghost swims in. Null for a pool-wide cut line. */
  laneIndex: number | null;
  color: string;
  meetName?: string;
  date?: string;
}

export interface RaceModel {
  heatName: string;
  course: Course;
  lanes: LaneEntry[];
  ghosts: GhostSpec[];
  revealFullNames: boolean;
  watermark: { enabled: boolean; text: string };
}

export interface SwimmerClock {
  timeInSeconds: number;
  lengths: number;
  splits: Split[];
  poolLength: number;
}

export interface Progress {
  elapsed: number;
  finished: boolean;
  distance: number;
  totalDistance: number;
  lengthIndex: number;
  withinLength: number;
  /** 0 is the start wall, 1 is the far wall. */
  fraction: number;
  direction: "right" | "left";
  strokeNow: Stroke;
}

export type WallPhase = "swim" | "approach" | "turn" | "finish";

export interface Standing {
  lane: number;
  laneIndex: number;
  name: string;
  place: number;
  gapSeconds: number;
  finished: boolean;
  timeInSeconds: number;
  splitLabel: string;
  color: string;
  progress: Progress;
}

export interface GhostDelta {
  id: string;
  mode: GhostMode;
  label: string;
  laneIndex: number | null;
  /** Positive when the real swimmer is ahead of the ghost pace. */
  aheadBySeconds: number;
}

export interface ParsedSwim {
  firstName: string;
  lastName: string;
  isMinor: boolean;
  age?: number;
  eventName: string;
  /** Team code ("TCA") and full name, when the file has them. */
  team?: string;
  teamName?: string;
  distance: number | null;
  stroke: Stroke;
  course: Course;
  /** The file didn't say which pool, so `course` is the likely one. */
  courseGuessed?: boolean;
  timeInSeconds: number;
  splits: Split[];
  meetName: string;
  date: string;
  lane?: number;
}

export interface ParseReport {
  format: "csv" | "sdif" | "hy3" | "meet-manager" | "pasted" | "unknown";
  swims: ParsedSwim[];
  warnings: string[];
  errors: string[];
}
