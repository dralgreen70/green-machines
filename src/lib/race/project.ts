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
  /** Lane whose looks this swimmer has; the same for every lane of one swimmer. */
  look?: number;
  /** Final time in seconds, used for pace and finish effects. */
  finalTime: number;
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

/** Real (non-ghost) entries with their race clocks, in lane order. */
export function raceEntries(model: RaceModel): RankedSwimmer[] {
  const ranked: RankedSwimmer[] = [];
  model.lanes.forEach((lane, index) => {
    if (lane.timeInSeconds == null || lane.timeInSeconds <= 0) return;
    if (!lane.firstName && !lane.query) return;
    ranked.push({
      laneIndex: index,
      lane: index + 1,
      name: lane.label ?? raceLabel(lane.firstName || lane.query, lane.lastName, {
        revealFullName: model.revealFullNames,
      }),
      color: lane.color,
      stroke: lane.stroke,
      clock: {
        timeInSeconds: lane.timeInSeconds,
        lengths: Math.max(1, lane.lengths),
        splits: lane.splits,
        poolLength: poolLengthFor(lane.course),
      },
    });
  });
  return ranked;
}

export function projectRace(model: RaceModel, elapsed: number): Projection {
  const ranked = raceEntries(model);
  const swimmers: ProjectedSwimmer[] = [];
  // Labelled lanes are all one person, so they all look like the first of them.
  const same = ranked.find((r) => model.lanes[r.laneIndex]?.label)?.laneIndex;

  ranked.forEach(({ laneIndex: index, name, clock, color, stroke }) => {
    swimmers.push({
      laneIndex: index,
      color,
      name,
      stroke,
      progress: progressAt(clock, elapsed, stroke),
      ghost: false,
      look: model.lanes[index]?.label ? same : index,
      finalTime: clock.timeInSeconds,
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
      finalTime: ghost.timeInSeconds,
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
