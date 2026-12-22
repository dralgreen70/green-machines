import { raceEntries } from "../project";
import { clockFromGhost, distanceAtTime } from "../timing";
import { poolLengthFor } from "../events";
import type { RaceModel, SwimmerClock } from "../types";

/** Someone taking the lead and keeping it for a moment. */
export interface LeadChange {
  /** Race seconds when they go by. */
  time: number;
  laneIndex: number;
  name: string;
  /** Lane of the swimmer who was ahead. */
  overLane: number;
}

/** What the crowd reacts to, worked out from the race itself. */
export interface Drama {
  leadChanges: LeadChange[];
  /** Race seconds when anyone reaches a wall, not counting the finish. */
  turns: number[];
  /** Race seconds of each finish, first to last. */
  finishes: number[];
  /** Lane of the first to finish, if anyone does. */
  winner: number | null;
  /** How loud the crowd is at a race second, 0 to 1. */
  excitement(raceTime: number): number;
}

const STEP = 0.05;
/** A swimmer has to hold the lead this long for it to count. */
const HOLD = 0.25;

const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** The camera asks every frame, and a race never changes. */
const cache = new WeakMap<RaceModel, Drama>();

/**
 * The crowd builds through the race, gets louder when it's close, jumps at
 * every lead change (more each time), and lifts the roof at the finish.
 */
export function raceDrama(model: RaceModel): Drama {
  const known = cache.get(model);
  if (known) return known;
  const drama = workOut(model);
  cache.set(model, drama);
  return drama;
}

function workOut(model: RaceModel): Drama {
  const entries = raceEntries(model);
  const finishes = entries.map((e) => e.clock.timeInSeconds).sort((a, b) => a - b);
  // Alone in the pool, the race is against the ghosts.
  const clocks: SwimmerClock[] = entries.map((e) => e.clock);
  const who = entries.map((e) => ({ laneIndex: e.laneIndex, name: e.name }));
  if (entries.length === 1) {
    for (const g of model.ghosts) {
      if (g.mode === "cut" || !(g.timeInSeconds > 0)) continue;
      clocks.push(clockFromGhost(g, poolLengthFor(g.course)));
      who.push({ laneIndex: g.laneIndex ?? entries[0]!.laneIndex, name: g.label });
    }
  }
  const win = finishes[0] ?? 0;
  const turns = entries.flatMap((e) =>
    e.clock.splits.map((s) => s.cumulativeSplitTime).filter((t) => t > 0 && t < e.clock.timeInSeconds - 0.5)
  );

  const leadChanges: LeadChange[] = [];
  const passed = (time: number, by: number, over: number) =>
    leadChanges.push({ time, ...who[by]!, overLane: who[over]!.laneIndex });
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
      passed(since, first, leader);
      leader = first;
      rival = -1;
    }
  }
  // A pass right at the wall counts even without time to hold it.
  if (rival >= 0) passed(since, rival, leader);

  const excitement = (raceTime: number): number => {
    if (!finishes.length || raceTime < 0) return 0;
    if (raceTime >= win) return clamp(1 - Math.max(0, raceTime - win - 1.5) * 0.09);
    const progress = raceTime / win;
    const gap = gaps[Math.min(gaps.length - 1, Math.floor(raceTime / STEP))] ?? 5;
    const close = Math.exp(-gap / 0.9);
    let level = 0.16 + 0.2 * progress ** 1.6 + 0.16 * close * (0.3 + 0.7 * progress);
    leadChanges.forEach((change, n) => {
      const age = raceTime - change.time;
      if (age < 0) return;
      // Each change lifts the noise for good, and spikes it for a moment.
      level += 0.05 + (0.2 + 0.05 * n) * Math.min(1, age / 0.25) * Math.exp(-age / 2.4);
    });
    level += 0.22 * clamp((progress - 0.82) / 0.18);
    // The start itself brings a cheer once the swimmers are in.
    level += 0.14 * Math.exp(-(((raceTime - 1.6) / 1.2) ** 2));
    return clamp(level);
  };
  const winner = entries.find((e) => e.clock.timeInSeconds === win)?.laneIndex ?? null;
  return { leadChanges, turns, finishes, winner, excitement };
}

/** A line of light across the finish wall, set off by the first touch. */
export interface FinishFlash {
  /** Which end of the pool, 0 or 1. */
  end: 0 | 1;
  /** Lane it spreads from. */
  laneIndex: number;
  /** Race seconds since the touch. */
  since: number;
}

export const FLASH_SECONDS = 1.1;

/** The finish flash at this race second, or null when there isn't one. */
export function finishFlash(model: RaceModel, raceTime: number): FinishFlash | null {
  const { finishes, winner } = raceDrama(model);
  const since = raceTime - (finishes[0] ?? Infinity);
  if (winner == null || since < 0 || since >= FLASH_SECONDS) return null;
  const lengths = raceEntries(model).find((e) => e.laneIndex === winner)?.clock.lengths ?? 1;
  return { end: lengths % 2 === 1 ? 1 : 0, laneIndex: winner, since };
}

/** How the stands look at a race second. */
export interface CrowdMood {
  /** Seconds the crowd moves by: the race clock, so slow motion slows them too. */
  time: number;
  /** 0 to 1, how worked up they are. */
  excitement: number;
  /** 0 to 1, a jump to their feet: at each lead change, and biggest at the finish. */
  lift: number;
}

export function crowdMood(model: RaceModel, raceTime: number): CrowdMood {
  const { excitement, leadChanges, finishes } = raceDrama(model);
  let lift = 0;
  for (const change of leadChanges) {
    const age = raceTime - change.time;
    if (age > 0) lift = Math.max(lift, 0.5 * Math.min(1, age / 0.3) * Math.exp(-age / 1.3));
  }
  const since = raceTime - (finishes[0] ?? Infinity);
  if (since > 0) lift = Math.max(lift, Math.min(1, since / 0.35) * (0.3 + 0.7 * Math.exp(-Math.max(0, since - 2.5) / 3)));
  // Sound can jump at the touch; people take a moment to leave their seats.
  const now = excitement(raceTime);
  const before = since > 0 ? excitement(raceTime - since - 0.001) : now;
  return { time: raceTime, excitement: before + (now - before) * clamp(since > 0 ? since / 0.35 : 1), lift };
}

/** The share of the crowd on its feet with arms up. */
export function standingShare({ excitement, lift }: CrowdMood): number {
  return clamp(0.05 + 0.6 * excitement ** 1.3 + 0.35 * lift);
}
