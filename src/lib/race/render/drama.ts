import { raceEntries } from "../project";
import { clockFromGhost, distanceAtTime } from "../timing";
import { poolLengthFor } from "../events";
import type { RaceModel, SwimmerClock } from "../types";

/** What the crowd reacts to, worked out from the race itself. */
export interface Drama {
  /** Race seconds when someone new takes the lead and keeps it for a moment. */
  leadChanges: number[];
  /** Race seconds when anyone reaches a wall, not counting the finish. */
  turns: number[];
  /** Race seconds of each finish, first to last. */
  finishes: number[];
  /** How loud the crowd is at a race second, 0 to 1. */
  excitement(raceTime: number): number;
}

const STEP = 0.05;
/** A swimmer has to hold the lead this long for it to count. */
const HOLD = 0.25;

const clamp = (v: number) => Math.max(0, Math.min(1, v));

/**
 * The crowd builds through the race, gets louder when it's close, jumps at
 * every lead change (more each time), and lifts the roof at the finish.
 */
export function raceDrama(model: RaceModel): Drama {
  const entries = raceEntries(model);
  const finishes = entries.map((e) => e.clock.timeInSeconds).sort((a, b) => a - b);
  // Alone in the pool, the race is against the ghosts.
  const clocks: SwimmerClock[] = entries.map((e) => e.clock);
  if (entries.length === 1) {
    for (const g of model.ghosts) {
      if (g.mode !== "cut" && g.timeInSeconds > 0) clocks.push(clockFromGhost(g, poolLengthFor(g.course)));
    }
  }
  const win = finishes[0] ?? 0;
  const turns = entries.flatMap((e) =>
    e.clock.splits.map((s) => s.cumulativeSplitTime).filter((t) => t > 0 && t < e.clock.timeInSeconds - 0.5)
  );

  const leadChanges: number[] = [];
  const gaps: number[] = [];
  let leader = -1;
  let rival = -1;
  let since = 0;
  for (let i = 0; i * STEP <= win; i += 1) {
    const t = i * STEP;
    let first = -1;
    let best = -1;
    let second = -1;
    clocks.forEach((clock, k) => {
      const d = distanceAtTime(clock, t);
      if (d > best) {
        second = best;
        best = d;
        first = k;
      } else if (d > second) second = d;
    });
    gaps.push(second < 0 ? 5 : best - second);
    // Everyone is level off the blocks, so the first lead isn't a change.
    if (t < 3 || leader < 0) {
      leader = first;
      continue;
    }
    if (first === leader) rival = -1;
    else if (first !== rival) {
      rival = first;
      since = t;
    } else if (t - since >= HOLD) {
      leadChanges.push(since);
      leader = first;
      rival = -1;
    }
  }
  // A pass right at the wall counts even without time to hold it.
  if (rival >= 0) leadChanges.push(since);

  const excitement = (raceTime: number): number => {
    if (!finishes.length || raceTime < 0) return 0;
    if (raceTime >= win) return clamp(1 - Math.max(0, raceTime - win - 1.5) * 0.09);
    const progress = raceTime / win;
    const gap = gaps[Math.min(gaps.length - 1, Math.floor(raceTime / STEP))] ?? 5;
    const close = Math.exp(-gap / 0.9);
    let level = 0.16 + 0.2 * progress ** 1.6 + 0.16 * close * (0.3 + 0.7 * progress);
    leadChanges.forEach((at, n) => {
      const age = raceTime - at;
      if (age < 0) return;
      // Each change lifts the noise for good, and spikes it for a moment.
      level += 0.035 + (0.13 + 0.03 * n) * Math.min(1, age / 0.25) * Math.exp(-age / 2.4);
    });
    level += 0.22 * clamp((progress - 0.82) / 0.18);
    // The start itself brings a cheer once the swimmers are in.
    level += 0.14 * Math.exp(-(((raceTime - 1.6) / 1.2) ** 2));
    return clamp(level);
  };
  return { leadChanges, turns, finishes, excitement };
}
