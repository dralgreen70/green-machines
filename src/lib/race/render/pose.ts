import { turnStyle } from "../events";
import type { Progress, Stroke } from "../types";

/**
 * How a swimmer should look at one instant. Pure data, derived only from the
 * race clock, so the live view, the preview, and the exported video agree.
 */
export type PoseMode =
  | "dive"
  | "underwater"
  | "surface"
  | "flip"
  | "touch"
  | "finished";

export interface SwimPose {
  mode: PoseMode;
  stroke: Stroke;
  /** 0..1 position in the stroke cycle, tied to distance so it matches speed. */
  phase: number;
  /** 0 at the surface, 1 fully submerged. */
  depth: number;
  /** Flip-turn tuck, 0..1. */
  tuck: number;
  /** Distance swum from the wall this length started at, in pool units. */
  along: number;
  /** World x along the pool (0 is the start wall). */
  worldX: number;
  /** +1 swimming away from the start wall, -1 swimming back. */
  heading: 1 | -1;
  /** Seconds since the start. */
  elapsed: number;
}

/** Pool units covered by one full stroke cycle. */
export function strokeLength(stroke: Stroke): number {
  switch (stroke) {
    case "breaststroke":
      return 2.15;
    case "butterfly":
      return 1.95;
    case "backstroke":
      return 2.1;
    default:
      return 2.0;
  }
}

/** How far a swimmer stays underwater off the start and each wall. */
export function underwaterDistance(stroke: Stroke): number {
  switch (stroke) {
    case "backstroke":
      return 8;
    case "butterfly":
      return 7;
    case "breaststroke":
      return 4;
    default:
      return 5;
  }
}

/** Seconds from the start signal to hitting the water. */
export const DIVE_SECONDS = 0.72;

const FLIP_ZONE = 1.4;
const TOUCH_ZONE = 1.1;

export function poseFor(progress: Progress, poolLength: number): SwimPose {
  const stroke = progress.strokeNow;
  const lengths = Math.max(1, Math.round(progress.totalDistance / Math.max(poolLength, 1)));
  const heading: 1 | -1 = progress.lengthIndex % 2 === 0 ? 1 : -1;
  const along = Math.max(0, Math.min(poolLength, progress.withinLength * poolLength));
  const worldX = heading === 1 ? along : poolLength - along;
  const phase = (((progress.distance / strokeLength(stroke)) % 1) + 1) % 1;
  const base = {
    stroke,
    phase,
    along,
    worldX,
    heading,
    elapsed: progress.elapsed,
    tuck: 0,
    depth: 0,
  };

  if (progress.finished) {
    // Resting at the finish wall, facing it.
    const finalHeading: 1 | -1 = lengths % 2 === 1 ? 1 : -1;
    return {
      ...base,
      mode: "finished",
      heading: finalHeading,
      along: poolLength,
      worldX: finalHeading === 1 ? poolLength : 0,
    };
  }

  if (progress.lengthIndex === 0 && progress.elapsed < DIVE_SECONDS) {
    return { ...base, mode: "dive" };
  }

  const remaining = poolLength - along;
  const lastLength = progress.lengthIndex >= lengths - 1;

  if (!lastLength && turnStyle(stroke) === "flip" && remaining < FLIP_ZONE) {
    return { ...base, mode: "flip", tuck: 1 - remaining / FLIP_ZONE, depth: 0.35 };
  }
  if (remaining < TOUCH_ZONE) {
    return { ...base, mode: "touch", depth: 0 };
  }

  const uw = underwaterDistance(stroke);
  if (along < uw) {
    const rise = Math.max(0, Math.min(1, (uw - along) / 1.6));
    return { ...base, mode: "underwater", depth: rise };
  }
  return { ...base, mode: "surface" };
}

/** Deterministic 0..1 noise from integers, for foam that stays put in the water. */
export function hash01(a: number, b = 0, c = 0): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
