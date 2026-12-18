import { formatTime } from "@/lib/utils";
import { parseRaceTime, strokeForLength } from "./events";
import type {
  GhostDelta,
  GhostSpec,
  Progress,
  Split,
  Standing,
  Stroke,
  SwimmerClock,
  WallPhase,
} from "./types";

interface Segment {
  t0: number;
  t1: number;
  d0: number;
  d1: number;
}

export function normalizeSplits(
  splits: Split[],
  totalDistance: number,
  totalTime: number
): Split[] {
  const sorted = splits
    .filter((split) => {
      if (
        !Number.isFinite(split.cumulativeSplitTime) ||
        split.cumulativeSplitTime <= 0
      ) {
        return false;
      }
      if (totalTime > 0 && split.cumulativeSplitTime > totalTime + 0.25) {
        return false;
      }
      return true;
    })
    .map((split) => ({ ...split }))
    .sort(
      (a, b) =>
        a.cumulativeSplitTime - b.cumulativeSplitTime || a.distance - b.distance
    );
  if (!sorted.length || totalDistance <= 0) return [];

  const distancesRise = sorted.every(
    (split, index) => split.distance > (index === 0 ? 0 : sorted[index - 1]!.distance)
  );
  if (!distancesRise) {
    const each = totalDistance / sorted.length;
    let previous = 0;
    return sorted.map((split, index) => {
      const cumulative =
        split.cumulativeSplitTime > previous
          ? split.cumulativeSplitTime
          : previous + Math.max(split.splitTime, 0);
      const splitTime = Math.max(0, cumulative - previous);
      previous = cumulative;
      return {
        distance: each * (index + 1),
        splitTime,
        cumulativeSplitTime: cumulative,
      };
    });
  }

  let previousTime = 0;
  return sorted.map((split) => {
    const splitTime =
      split.splitTime > 0
        ? split.splitTime
        : Math.max(0, split.cumulativeSplitTime - previousTime);
    previousTime = split.cumulativeSplitTime;
    return { ...split, splitTime };
  });
}

function segmentsFor(clock: SwimmerClock): Segment[] {
  const totalDistance = Math.max(clock.poolLength, clock.lengths * clock.poolLength);
  const splits = normalizeSplits(clock.splits, totalDistance, clock.timeInSeconds);
  const segments: Segment[] = [];
  let t0 = 0;
  let d0 = 0;
  for (const split of splits) {
    const t1 = split.cumulativeSplitTime;
    const d1 = Math.min(totalDistance, split.distance);
    if (t1 > t0 && d1 >= d0) {
      segments.push({ t0, t1, d0, d1 });
      t0 = t1;
      d0 = d1;
    }
  }
  if (t0 < clock.timeInSeconds - 0.001 && d0 < totalDistance - 0.001) {
    segments.push({
      t0,
      t1: clock.timeInSeconds,
      d0,
      d1: totalDistance,
    });
  }
  if (!segments.length) {
    segments.push({ t0: 0, t1: clock.timeInSeconds, d0: 0, d1: totalDistance });
  }
  return segments;
}

export function distanceAtTime(clock: SwimmerClock, elapsed: number): number {
  const totalDistance = clock.lengths * clock.poolLength;
  if (elapsed <= 0 || totalDistance <= 0) return 0;
  if (elapsed >= clock.timeInSeconds) return totalDistance;
  if (!clock.splits.length) {
    return (elapsed / clock.timeInSeconds) * totalDistance;
  }
  for (const segment of segmentsFor(clock)) {
    if (elapsed <= segment.t1) {
      const span = segment.t1 - segment.t0;
      const portion = span <= 0 ? 1 : (elapsed - segment.t0) / span;
      return segment.d0 + portion * (segment.d1 - segment.d0);
    }
  }
  return totalDistance;
}

export function timeAtDistance(clock: SwimmerClock, distance: number): number {
  const totalDistance = clock.lengths * clock.poolLength;
  if (distance <= 0 || totalDistance <= 0) return 0;
  if (distance >= totalDistance) return clock.timeInSeconds;
  if (!clock.splits.length) {
    return (distance / totalDistance) * clock.timeInSeconds;
  }
  const segments = segmentsFor(clock);
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index]!;
    const last = index === segments.length - 1;
    if (distance <= segment.d1 || last) {
      const span = segment.d1 - segment.d0;
      const portion = span <= 0 ? 1 : (distance - segment.d0) / span;
      const clamped = Math.min(1, Math.max(0, portion));
      return segment.t0 + clamped * (segment.t1 - segment.t0);
    }
  }
  return clock.timeInSeconds;
}

export function progressAt(
  clock: SwimmerClock,
  elapsed: number,
  stroke: Stroke
): Progress {
  const totalDistance = Math.max(0, clock.lengths * clock.poolLength);
  const t = Math.max(0, elapsed);
  const finished = t >= clock.timeInSeconds;
  const distance = finished ? totalDistance : distanceAtTime(clock, t);
  let lengthIndex = 0;
  let withinLength = 0;
  if (clock.poolLength > 0 && totalDistance > 0) {
    const lengthFloat = distance / clock.poolLength;
    if (finished) {
      lengthIndex = Math.max(0, clock.lengths - 1);
      withinLength = 1;
    } else {
      lengthIndex = Math.min(clock.lengths - 1, Math.floor(lengthFloat));
      withinLength = lengthFloat - Math.floor(lengthFloat);
      if (lengthIndex < 0) lengthIndex = 0;
    }
  }
  const direction = travelDirection(lengthIndex);
  const fraction = finished
    ? clock.lengths % 2 === 1
      ? 1
      : 0
    : direction === "right"
      ? withinLength
      : 1 - withinLength;
  return {
    elapsed: t,
    finished,
    distance,
    totalDistance,
    lengthIndex,
    withinLength: finished ? 1 : withinLength,
    fraction,
    direction,
    strokeNow: strokeForLength(stroke, lengthIndex, clock.lengths),
  };
}

/**
 * Direction follows the length, not the fraction. A swimmer on an even length
 * travels toward the far wall; on an odd length they travel back to the start.
 */
export function travelDirection(lengthIndex: number): "right" | "left" {
  return lengthIndex % 2 === 0 ? "right" : "left";
}

export function wallPhase(progress: Progress, lengths: number): WallPhase {
  if (progress.finished) return "finish";
  if (progress.withinLength >= 0.9) {
    return progress.lengthIndex >= lengths - 1 ? "finish" : "approach";
  }
  if (progress.withinLength <= 0.08 && progress.lengthIndex > 0) return "turn";
  return "swim";
}

export function strokeCycle(elapsed: number, stroke: Stroke): number {
  const rate =
    stroke === "breaststroke"
      ? 0.62
      : stroke === "butterfly"
        ? 0.78
        : stroke === "backstroke"
          ? 1.05
          : stroke === "im"
            ? 0.9
            : 1.15;
  const cycle = (Math.max(0, elapsed) * rate) % 1;
  return cycle;
}

export function liveSplitLabel(clock: SwimmerClock, elapsed: number): string {
  if (elapsed >= clock.timeInSeconds) return formatTime(clock.timeInSeconds);
  const done = normalizeSplits(
    clock.splits,
    clock.lengths * clock.poolLength,
    clock.timeInSeconds
  ).filter((split) => split.cumulativeSplitTime <= elapsed + 0.001);
  if (done.length) return formatTime(done[done.length - 1]!.cumulativeSplitTime);
  return "—";
}

export interface RankedSwimmer {
  laneIndex: number;
  lane: number;
  name: string;
  color: string;
  stroke: Stroke;
  clock: SwimmerClock;
}

export function standingsAt(swimmers: RankedSwimmer[], elapsed: number): Standing[] {
  const rows = swimmers
    .filter((swimmer) => swimmer.clock.timeInSeconds > 0)
    .map((swimmer) => {
      const progress = progressAt(swimmer.clock, elapsed, swimmer.stroke);
      return { swimmer, progress };
    });

  rows.sort((a, b) => {
    if (a.progress.finished !== b.progress.finished) {
      return a.progress.finished ? -1 : 1;
    }
    if (a.progress.finished && b.progress.finished) {
      return a.swimmer.clock.timeInSeconds - b.swimmer.clock.timeInSeconds;
    }
    const aFraction =
      a.progress.totalDistance > 0
        ? a.progress.distance / a.progress.totalDistance
        : 0;
    const bFraction =
      b.progress.totalDistance > 0
        ? b.progress.distance / b.progress.totalDistance
        : 0;
    if (Math.abs(bFraction - aFraction) > 1e-9) return bFraction - aFraction;
    return a.swimmer.clock.timeInSeconds - b.swimmer.clock.timeInSeconds;
  });

  const leader = rows[0];
  return rows.map((row, index) => {
    let gapSeconds = 0;
    if (leader && index > 0) {
      if (row.progress.finished && leader.progress.finished) {
        gapSeconds =
          row.swimmer.clock.timeInSeconds - leader.swimmer.clock.timeInSeconds;
      } else {
        const fraction =
          row.progress.totalDistance > 0
            ? row.progress.distance / row.progress.totalDistance
            : 0;
        const leaderDistance = fraction * leader.progress.totalDistance;
        const leaderTime = timeAtDistance(leader.swimmer.clock, leaderDistance);
        gapSeconds = Math.max(0, elapsed - leaderTime);
      }
    }
    return {
      lane: row.swimmer.lane,
      laneIndex: row.swimmer.laneIndex,
      name: row.swimmer.name,
      place: index + 1,
      gapSeconds,
      finished: row.progress.finished,
      timeInSeconds: row.swimmer.clock.timeInSeconds,
      splitLabel: liveSplitLabel(row.swimmer.clock, elapsed),
      color: row.swimmer.color,
      progress: row.progress,
    };
  });
}

export function formatGap(gapSeconds: number, place: number): string {
  if (place === 1) return "LEAD";
  const rounded = Math.max(0, Math.round(gapSeconds * 100) / 100);
  return `+${rounded.toFixed(2)}`;
}

export function compareToGhost(
  swimmer: SwimmerClock,
  ghost: SwimmerClock,
  elapsed: number,
  stroke: Stroke = "freestyle"
): { aheadBySeconds: number; swimmer: Progress; ghost: Progress } {
  const swimmerProgress = progressAt(swimmer, elapsed, stroke);
  const ghostProgress = progressAt(ghost, elapsed, stroke);
  const fraction =
    swimmerProgress.totalDistance > 0
      ? swimmerProgress.distance / swimmerProgress.totalDistance
      : 0;
  const ghostDistance = fraction * ghostProgress.totalDistance;
  const ghostTime = timeAtDistance(ghost, ghostDistance);
  return {
    aheadBySeconds: ghostTime - Math.min(elapsed, swimmer.timeInSeconds),
    swimmer: swimmerProgress,
    ghost: ghostProgress,
  };
}

export function clockFromGhost(ghost: GhostSpec, poolLength: number): SwimmerClock {
  return {
    timeInSeconds: ghost.timeInSeconds,
    lengths: ghost.lengths,
    splits: ghost.splits,
    poolLength,
  };
}

export function ghostDeltas(
  swimmers: RankedSwimmer[],
  ghosts: GhostSpec[],
  elapsed: number,
  poolLength: number
): GhostDelta[] {
  const leader = standingsAt(swimmers, elapsed)[0];
  return ghosts
    .filter((ghost) => ghost.timeInSeconds > 0)
    .map((ghost) => {
      const ghostClock = clockFromGhost(ghost, poolLength);
      const lane =
        ghost.mode === "cut"
          ? swimmers.find((item) => item.laneIndex === leader?.laneIndex)
          : swimmers.find((item) => item.laneIndex === ghost.laneIndex);
      if (!lane) {
        return {
          id: ghost.id,
          mode: ghost.mode,
          label: ghost.label,
          laneIndex: ghost.mode === "cut" ? null : ghost.laneIndex,
          aheadBySeconds: 0,
        };
      }
      const comparison = compareToGhost(
        lane.clock,
        ghostClock,
        elapsed,
        lane.stroke
      );
      return {
        id: ghost.id,
        mode: ghost.mode,
        label: ghost.label,
        laneIndex: ghost.mode === "cut" ? null : ghost.laneIndex,
        aheadBySeconds: comparison.aheadBySeconds,
      };
    });
}

export function splitsFromCumulative(
  cumulativeTimes: number[],
  splitDistance: number
): Split[] {
  let previous = 0;
  return cumulativeTimes.map((cumulative, index) => {
    const splitTime = Math.round((cumulative - previous) * 100) / 100;
    previous = cumulative;
    return {
      distance: splitDistance * (index + 1),
      splitTime,
      cumulativeSplitTime: Math.round(cumulative * 100) / 100,
    };
  });
}

export function splitsFromIntervals(
  intervals: number[],
  splitDistance: number
): Split[] {
  let cumulative = 0;
  return intervals.map((splitTime, index) => {
    cumulative = Math.round((cumulative + splitTime) * 100) / 100;
    return {
      distance: splitDistance * (index + 1),
      splitTime: Math.round(splitTime * 100) / 100,
      cumulativeSplitTime: cumulative,
    };
  });
}

/**
 * Accepts interval splits (`28.10, 30.32`) or cumulative splits that end on
 * the finish time (`28.10, 58.42`).
 */
export function parseSplitField(
  text: string,
  finishTime: number,
  totalDistance: number
): Split[] {
  const parts = text
    .split(/[;|,]+|\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const values: number[] = [];
  for (const part of parts) {
    const value = parseRaceTime(part);
    if (value != null) values.push(value);
  }
  if (!values.length || totalDistance <= 0) return [];
  const each = totalDistance / values.length;
  const increasing = values.every(
    (value, index) => index === 0 || value > values[index - 1]!
  );
  const last = values[values.length - 1]!;
  if (increasing && finishTime > 0 && Math.abs(last - finishTime) < 0.051) {
    return splitsFromCumulative(values, each);
  }
  return splitsFromIntervals(values, each);
}
