/**
 * World coordinates: x runs along the pool in pool units (0 is the start
 * wall), y runs across the pool in lanes (lane 1 spans 0..1).
 */
export interface WorldBox {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** Real lane width in pool units, used to keep swimmers in proportion. */
export const LANE_WIDTH_UNITS = 2.5;
export const LANE_COUNT = 10;
/** Deck shown behind the blocks and past the far wall. */
export const DECK_BEHIND = 2.6;
export const DECK_AHEAD = 1.8;

/** The whole pool, for the wide studio view. */
export function wideCamera(poolLength: number): WorldBox {
  return { x0: -DECK_BEHIND + 0.4, x1: poolLength + DECK_AHEAD - 0.4, y0: -0.55, y1: LANE_COUNT + 0.55 };
}

export interface FollowInput {
  poolLength: number;
  /** Lanes (0-based) that hold a swimmer or a ghost. */
  lanes: number[];
  /** World x of every real swimmer at a few recent instants, newest last. */
  samples: Array<{ xs: number[]; leaderX: number | null }>;
  /** Pixel size of the area the pool is drawn into. */
  viewWidth: number;
  viewHeight: number;
  /** "start" frames the blocks, "finish" frames the touch wall, "follow" tracks the race. */
  framing: "start" | "follow" | { finishX: number };
  /**
   * Fractions of the view covered by overlays near the start wall (before)
   * and the far wall (after); the camera may look past the deck by that much
   * so walls are never hidden behind graphics.
   */
  safe?: { before: number; after: number };
}

function laneSpan(lanes: number[]): { lo: number; hi: number } {
  const used = lanes.length ? lanes : [4, 5];
  let lo = Math.min(...used) - 0.55;
  let hi = Math.max(...used) + 1.55;
  const minSpan = 3.4;
  if (hi - lo < minSpan) {
    const mid = (lo + hi) / 2;
    lo = mid - minSpan / 2;
    hi = mid + minSpan / 2;
  }
  const min = -0.6;
  const max = LANE_COUNT + 0.6;
  if (lo < min) {
    hi += min - lo;
    lo = min;
  }
  if (hi > max) {
    lo -= hi - max;
    hi = max;
  }
  return { lo: Math.max(min, lo), hi: Math.min(max, hi) };
}

/**
 * A vertical broadcast camera: the pool runs up the screen, the occupied lanes
 * fill the width, and the window along the pool follows the race.
 */
export function followCamera(input: FollowInput): WorldBox {
  const { poolLength, viewWidth, viewHeight } = input;
  let { lo, hi } = laneSpan(input.lanes);
  const fullAlong = poolLength + DECK_BEHIND + DECK_AHEAD;
  // Along-pool units visible when lanes fill the width at true proportions.
  let visible = (viewHeight / viewWidth) * (hi - lo) * LANE_WIDTH_UNITS;
  if (visible > fullAlong) {
    // Wider than needed: show more lanes instead of letterboxing.
    const span = Math.min(LANE_COUNT + 1.2, (fullAlong * viewWidth) / (viewHeight * LANE_WIDTH_UNITS));
    const mid = (lo + hi) / 2;
    lo = Math.max(-0.6, mid - span / 2);
    hi = Math.min(LANE_COUNT + 0.6, lo + span);
    lo = Math.max(-0.6, hi - span);
    visible = Math.min(fullAlong, (viewHeight / viewWidth) * (hi - lo) * LANE_WIDTH_UNITS);
  }

  const safe = input.safe ?? { before: 0, after: 0 };
  const minCenter = -DECK_BEHIND - visible * safe.before + visible / 2;
  const maxCenter = poolLength + DECK_AHEAD + visible * safe.after - visible / 2;
  let center: number;
  if (input.framing === "start") {
    center = minCenter;
  } else if (typeof input.framing === "object") {
    center = input.framing.finishX;
  } else {
    const centers = input.samples.map(({ xs, leaderX }) => {
      if (!xs.length) return poolLength / 2;
      const lo2 = Math.min(...xs);
      const hi2 = Math.max(...xs);
      if (hi2 - lo2 < visible * 0.72 || leaderX == null) return (lo2 + hi2) / 2;
      // Too spread out to keep everyone: favor the leader.
      return leaderX;
    });
    center = centers.length
      ? centers.reduce((sum, value) => sum + value, 0) / centers.length
      : poolLength / 2;
  }
  if (minCenter > maxCenter) center = (minCenter + maxCenter) / 2;
  else center = Math.max(minCenter, Math.min(maxCenter, center));
  return { x0: center - visible / 2, x1: center + visible / 2, y0: lo, y1: hi };
}

/** Ease between two boxes, for camera moves between framings. */
export function blendBox(a: WorldBox, b: WorldBox, t: number): WorldBox {
  const k = Math.max(0, Math.min(1, t));
  const e = k * k * (3 - 2 * k);
  return {
    x0: a.x0 + (b.x0 - a.x0) * e,
    x1: a.x1 + (b.x1 - a.x1) * e,
    y0: a.y0 + (b.y0 - a.y0) * e,
    y1: a.y1 + (b.y1 - a.y1) * e,
  };
}
