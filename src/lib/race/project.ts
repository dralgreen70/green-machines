import { poolLengthFor } from "./events";
import { raceLabel } from "./privacy";
import {
  clockFromGhost,
  ghostDeltas,
  progressAt,
  standingsAt,
  type RankedSwimmer,
} from "./timing";
import type {
  GhostDelta,
  Progress,
  RaceModel,
  Standing,
  Stroke,
} from "./types";

export interface ProjectedSwimmer {
  laneIndex: number;
  color: string;
  name: string;
  stroke: Stroke;
  progress: Progress;
  ghost: boolean;
}

export interface CutLine {
  fraction: number;
  label: string;
}

export interface Projection {
  swimmers: ProjectedSwimmer[];
  standings: Standing[];
  deltas: GhostDelta[];
  cuts: CutLine[];
  duration: number;
}

export function projectRace(model: RaceModel, elapsed: number): Projection {
  const ranked: RankedSwimmer[] = [];
  const swimmers: ProjectedSwimmer[] = [];

  model.lanes.forEach((lane, index) => {
    if (lane.timeInSeconds == null || lane.timeInSeconds <= 0) return;
    if (!lane.firstName && !lane.query) return;
    const clock = {
      timeInSeconds: lane.timeInSeconds,
      lengths: Math.max(1, lane.lengths),
      splits: lane.splits,
      poolLength: poolLengthFor(lane.course),
    };
    const name = raceLabel(lane.firstName || lane.query, lane.lastName, {
      revealFullName: model.revealFullNames,
    });
    ranked.push({
      laneIndex: index,
      lane: index + 1,
      name,
      color: lane.color,
      stroke: lane.stroke,
      clock,
    });
    swimmers.push({
      laneIndex: index,
      color: lane.color,
      name,
      stroke: lane.stroke,
      progress: progressAt(clock, elapsed, lane.stroke),
      ghost: false,
    });
  });

  const cuts: CutLine[] = [];
  for (const ghost of model.ghosts) {
    if (ghost.timeInSeconds <= 0) continue;
    const clock = {
      ...clockFromGhost(ghost, poolLengthFor(ghost.course)),
      poolLength: poolLengthFor(ghost.course),
    };
    const progress = progressAt(clock, elapsed, ghost.stroke);
    if (ghost.mode === "cut") {
      cuts.push({
        fraction: progress.finished ? (ghost.lengths % 2 === 1 ? 1 : 0) : progress.fraction,
        label: ghost.label || "Cut",
      });
      continue;
    }
    const laneIndex = ghost.laneIndex ?? 0;
    swimmers.push({
      laneIndex,
      color: ghost.color || "#e2e8f0",
      name: ghost.label,
      stroke: ghost.stroke,
      progress,
      ghost: true,
    });
  }

  const times = [
    ...ranked.map((swimmer) => swimmer.clock.timeInSeconds),
    ...model.ghosts.map((ghost) => ghost.timeInSeconds),
  ].filter((time) => time > 0);

  return {
    swimmers,
    standings: standingsAt(ranked, elapsed),
    deltas: ghostDeltas(
      ranked,
      model.ghosts,
      elapsed,
      poolLengthFor(model.course)
    ),
    cuts,
    duration: Math.max(1, ...times, 0),
  };
}
