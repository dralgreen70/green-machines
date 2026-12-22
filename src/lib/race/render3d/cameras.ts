import type { Broadcast } from "../render/broadcast";
import { raceDrama } from "../render/drama";
import { poseFor } from "../render/pose";
import { projectRace, type ProjectedSwimmer } from "../project";
import type { RaceModel } from "../types";
import { clamp, mix, smooth, type V3 } from "./motion";
import { LANES, LANE_W, POOL_W, laneCenter } from "./layout";

/** A camera placement in pool space (metres, y up, 0 at the water). */
export interface Shot {
  position: V3;
  target: V3;
  /** Vertical field of view in degrees. */
  fov: number;
  up?: V3;
  /** Lift the picture by this share of half the frame, to clear graphics. */
  lift?: number;
  /** What the lens is focused on, and how soft everything else gets (0 to 1). Cinematic only. */
  focus?: V3;
  blur?: number;
}

export type StudioView = "tv" | "chase" | "underwater" | "overhead";

export const STUDIO_VIEWS: Array<{ id: StudioView; label: string }> = [
  { id: "tv", label: "TV" },
  { id: "chase", label: "Chase" },
  { id: "underwater", label: "Underwater" },
  { id: "overhead", label: "Overhead" },
];

/** Extra turn and tilt from dragging, in radians. */
export interface Orbit {
  yaw: number;
  tilt: number;
  /** 1 is the normal distance. */
  zoom: number;
}

export const NO_ORBIT: Orbit = { yaw: 0, tilt: 0, zoom: 1 };

export function mixShots(a: Shot, b: Shot, t: number): Shot {
  return mixPlain(a, b, smooth(t));
}

/** Blend by a share that is already eased. */
function mixPlain(a: Shot, b: Shot, k: number): Shot {
  const v = (p: V3, q: V3): V3 => [mix(p[0], q[0], k), mix(p[1], q[1], k), mix(p[2], q[2], k)];
  return {
    position: v(a.position, b.position),
    target: v(a.target, b.target),
    fov: mix(a.fov, b.fov, k),
    lift: mix(a.lift ?? 0, b.lift ?? 0, k),
    focus: a.focus && b.focus ? v(a.focus, b.focus) : a.focus ?? b.focus,
    blur: mix(a.blur ?? 0, b.blur ?? 0, k),
  };
}

function around(target: V3, distance: number, yaw: number, tilt: number): V3 {
  return [
    target[0] + distance * Math.cos(tilt) * Math.cos(yaw),
    target[1] + distance * Math.sin(tilt),
    target[2] + distance * Math.cos(tilt) * Math.sin(yaw),
  ];
}

export function usedLanes(model: RaceModel, swimmers: ProjectedSwimmer[]): { lo: number; hi: number } {
  const lanes = swimmers.map((s) => s.laneIndex);
  if (!lanes.length) return { lo: 3, hi: 5 };
  return { lo: clamp(Math.min(...lanes), 0, LANES - 1), hi: clamp(Math.max(...lanes), 0, LANES - 1) };
}

/**
 * How much each past instant counts toward where the camera is now. This is
 * the response of a critically damped spring, so the camera has the weight of
 * a real one on a rail, yet depends only on the race clock: scrubbing back or
 * exporting again gives exactly the same picture.
 */
const LOOK_BACK = 0.14;
const DAMPING = 0.3;
const WEIGHTS = (() => {
  const raw = Array.from({ length: 13 }, (_, i) => (i + 0.5) * Math.exp(-((i + 0.5) * LOOK_BACK) / DAMPING));
  const sum = raw.reduce((a, b) => a + b, 0);
  return raw.map((w) => w / sum);
})();

function damped(model: RaceModel, raceTime: number, at: (p: ReturnType<typeof projectRace>) => number): number {
  return WEIGHTS.reduce((sum, w, i) => sum + w * at(projectRace(model, Math.max(0, raceTime - i * LOOK_BACK))), 0);
}

/** Center of the race along the pool, followed with a little weight. */
export function raceCenter(model: RaceModel, raceTime: number, L: number): number {
  return damped(model, raceTime, (p) => {
    const live = p.swimmers.filter((s) => !s.ghost);
    const pool = live.length ? live : p.swimmers;
    if (!pool.length) return L / 2;
    const xs = pool.map((s) => poseFor(s.progress, L).worldX);
    const leader = p.standings[0];
    const lead = leader ? poseFor(leader.progress, L).worldX : xs[0]!;
    const middle = (Math.min(...xs) + Math.max(...xs)) / 2;
    // A spread-out field: stay closer to the leader.
    return mix(middle, lead, clamp((Math.max(...xs) - Math.min(...xs) - 5) / 8));
  });
}

/** The camera starts in early, so the pass itself is seen close up. */
const PUSH_IN = 1.5;
const HOLD_AFTER = 1.1;
const PULL_OUT = 1.6;

/**
 * The two swimmers trading the lead right now, and how far the camera has
 * pushed in on them (0 to 1). Passes that come quickly one after another
 * share a single push, so the camera never pumps in and out.
 */
export function passingNow(model: RaceModel, raceTime: number, L: number): { target: V3; across: number; push: number } | null {
  let shown = -Infinity;
  for (const change of raceDrama(model).leadChanges) {
    if (change.time - shown < PUSH_IN + HOLD_AFTER + PULL_OUT) continue;
    shown = change.time;
    const since = raceTime - change.time;
    if (since < -PUSH_IN || since > HOLD_AFTER + PULL_OUT) continue;
    const push = since < 0 ? smooth(1 + since / PUSH_IN) : 1 - smooth((since - HOLD_AFTER) / PULL_OUT);
    const lanes = [change.laneIndex, change.overLane];
    const x = damped(model, raceTime, (p) => {
      const xs = p.swimmers.filter((s) => lanes.includes(s.laneIndex)).map((s) => poseFor(s.progress, L).worldX);
      return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : L / 2;
    });
    return {
      target: [clamp(x, 1.5, L - 1.5), 0, (laneCenter(lanes[0]!) + laneCenter(lanes[1]!)) / 2],
      across: (Math.abs(lanes[0]! - lanes[1]!) + 1) * LANE_W,
      push,
    };
  }
  return null;
}

export function studioShot(
  view: StudioView, model: RaceModel, swimmers: ProjectedSwimmer[], raceTime: number,
  L: number, aspect: number, focusLane: number, orbit: Orbit = NO_ORBIT
): Shot {
  const { lo, hi } = usedLanes(model, swimmers);
  const middle = (laneCenter(lo) + laneCenter(hi)) / 2;
  const across = (hi - lo + 1) * LANE_W;
  const cx = raceCenter(model, raceTime, L);
  const place = (target: V3, distance: number, yaw: number, tilt: number, fov: number, minTilt = 0.06): Shot => ({
    target,
    fov,
    position: around(target, distance * orbit.zoom, yaw + orbit.yaw, clamp(tilt + orbit.tilt, minTilt, 1.5)),
  });
  switch (view) {
    case "overhead": {
      const fov = 34;
      const half = Math.tan((fov * Math.PI) / 360);
      const height = Math.max((L + 4.5) / 2 / (half * aspect), Math.min(POOL_W + 1.5, across + 5) / 2 / half);
      const target: V3 = [L / 2, 0, clamp(middle, (across + 5) / 2 - 1, POOL_W + 1 - (across + 5) / 2)];
      return { target, fov, position: around(target, height * orbit.zoom, Math.PI / 2 + orbit.yaw, clamp(1.5 + orbit.tilt, 0.1, 1.5)) };
    }
    case "chase": {
      const x = clamp(cx, -0.5, L - 1);
      const lane = swimmers.some((s) => s.laneIndex === focusLane) ? laneCenter(focusLane) : middle;
      const wide = { ...place([x + 0.8, 0, middle], 6.5 + across * 0.72, Math.PI + 0.3, 0.44, 40), focus: [x, 0, lane] as V3, blur: 0.6 };
      const pass = passingNow(model, raceTime, L);
      return pass
        ? mixShots(wide, { ...place(pass.target, 4.6 + pass.across * 0.5, Math.PI + 0.3, 0.4, 40), focus: pass.target, blur: 0.85 }, pass.push)
        : wide;
    }
    case "underwater": {
      const focus = swimmers.find((s) => s.laneIndex === focusLane) ?? swimmers[0];
      const x = focus ? poseFor(focus.progress, L).worldX : L / 2;
      // Swings round gently after a turn instead of jumping to the other side.
      const heading = focus
        ? damped(model, raceTime, (p) => {
            const then = p.swimmers.find((s) => s.laneIndex === focus.laneIndex && s.ghost === focus.ghost);
            return then?.progress.direction === "left" ? -1 : 1;
          })
        : 1;
      const lane = focus ? focus.laneIndex : 4;
      const z = laneCenter(lane);
      const side = lane >= LANES - 2 ? -1 : 1;
      const eased = clamp(mix(x, cx, 0.25) - heading * 0.8, 1.2, L - 1.2);
      const yaw = side * (Math.PI / 2) + orbit.yaw;
      const distance = 2.05 * clamp(orbit.zoom, 0.6, 1.4);
      const y = clamp(-1.05 - orbit.tilt * 1.6, -1.95, -0.35);
      return {
        target: [eased, -0.42, z],
        fov: 68,
        focus: [eased, -0.3, z],
        blur: 0.8,
        position: [
          clamp(eased + distance * Math.cos(yaw), 0.3, L - 0.3),
          y,
          clamp(z + distance * Math.sin(yaw), 0.1, POOL_W - 0.1),
        ],
      };
    }
    default: {
      const x = clamp(cx, L > 30 ? 6 : 5.5, L - (L > 30 ? 6 : 5.5));
      const wide = place([x, 0, middle + 0.3], 8.6 + across * 0.44, Math.PI / 2 + 0.12, 0.40, 34);
      const pass = passingNow(model, raceTime, L);
      return pass ? mixShots(wide, place(pass.target, 5 + pass.across * 0.5, Math.PI / 2 + 0.12, 0.36, 34), pass.push) : wide;
    }
  }
}

/** A finish closer than this gets an extra angle at the wall. */
export const PHOTO_FINISH = 0.3;
/** Race seconds around the first touch spent on that angle. */
const WALL_BEFORE = 0.42;
const WALL_AFTER = 0.2;

/** How far the finish camera has pushed in: eased up through the slow motion, and back out after it. */
export function finishPush(slow: { from: number; to: number } | null, raceTime: number): number {
  if (!slow || raceTime <= slow.from) return 0;
  return smooth((raceTime - slow.from) / 0.75) * (1 - smooth((raceTime - slow.to + 0.1) / 0.9));
}

/** The lanes that touched within a photo finish of the winner. */
function closeLanes(b: Broadcast): number[] {
  const first = b.finishes[0]?.time ?? 0;
  return b.finishes.filter((f) => f.time - first < PHOTO_FINISH).map((f) => f.laneIndex);
}

/** Underwater at the wall, looking across the lanes that are fighting for the touch. */
function wallShot(b: Broadcast, lanes: number[], finishX: number, raceTime: number): Shot {
  const L = b.poolLength;
  const first = b.finishes[0]!.time;
  const inward = finishX === 0 ? 1 : -1;
  const lo = Math.min(...lanes);
  const hi = Math.max(...lanes);
  // Look from the side where the next lane is empty, or its swimmer is farthest back.
  const next = (lane: number) => (lane < 0 || lane >= LANES ? -1 : (b.finishes.find((f) => f.laneIndex === lane)?.time ?? Infinity));
  const side = next(hi + 1) >= next(lo - 1) ? 1 : -1;
  const nearZ = laneCenter(side === 1 ? hi : lo);
  const farZ = laneCenter(side === 1 ? lo : hi);
  const creep = clamp((raceTime - first + WALL_BEFORE) / (WALL_BEFORE + WALL_AFTER));
  const x = finishX + inward * mix(1.7, 1.45, creep);
  return {
    position: [clamp(x, 0.4, L - 0.4), -1.6, clamp(nearZ + side * 2.7, 0.3, POOL_W - 0.3)],
    // Low enough that the farther swimmers show underneath the nearer one.
    target: [finishX + inward * 0.85, -0.62, nearZ],
    fov: 64,
    lift: 0.16,
    focus: [finishX + inward * 0.6, -0.2, mix(nearZ, farZ, 0.25)],
    blur: 0.4,
  };
}

/** The directed camera for the vertical video: blocks, start, chase, finish, results. */
export function broadcastShot(b: Broadcast, raceTime: number, videoTime: number): Shot {
  const L = b.poolLength;
  const { timeline } = b;
  const lanes = [
    ...b.entries.map((e) => e.laneIndex),
    ...b.model.ghosts.filter((g) => g.mode !== "cut" && g.laneIndex != null).map((g) => g.laneIndex as number),
  ];
  const lo = lanes.length ? Math.min(...lanes) : 3;
  const hi = lanes.length ? Math.max(...lanes) : 5;
  const middle = (laneCenter(lo) + laneCenter(hi)) / 2;
  const across = (hi - lo) * LANE_W + (hi === lo ? 3.6 : 2.7);
  const fov = 44;
  const fit = across / 2 / (Math.tan((fov * Math.PI) / 360) * (9 / 16));
  const lengths = Math.max(1, ...b.entries.map((e) => e.clock.lengths));
  const finishX = lengths % 2 === 1 ? L : 0;

  if (videoTime < timeline.intro - 1.15) {
    // Faces on the blocks, drifting past.
    const u = videoTime / Math.max(0.1, timeline.intro - 1.15);
    const target: V3 = [-0.4, 1.45, middle];
    return { target, fov, position: around(target, Math.max(10, fit * 0.92), mix(0.5, 0.24, u), 0.1), lift: 0.4 };
  }
  const cx = raceCenter(b.model, raceTime, L);
  let chase: Shot = {
    target: [clamp(cx, 0.6, L - 1.2) + 0.5, 0, middle],
    fov,
    position: [0, 0, 0],
    lift: 0.12,
  };
  // Drift slowly around the race so the picture never feels locked off.
  const drift = Math.PI + 0.24 + 0.16 * Math.sin(raceTime * 0.13 + 0.6);
  chase.position = around(chase.target, Math.max(7.4, fit), drift, clamp(0.5 + fit * 0.012, 0.5, 0.95));

  // Push in on a pass, when there's a wider field to push in from.
  const pass = hi > lo ? passingNow(b.model, raceTime, L) : null;
  if (pass) {
    const near: Shot = {
      target: pass.target,
      fov,
      position: around(pass.target, Math.max(6, pass.across / 2 / (Math.tan((fov * Math.PI) / 360) * (9 / 16))), drift, 0.46),
      lift: 0.12,
      focus: pass.target,
      blur: 0.7,
    };
    if (fit > 8) chase = mixShots(chase, near, pass.push);
  }

  const wideRace = clamp((fit - 7.5) / 9);
  const low: V3 = [mix(0.45, 1.7, wideRace), mix(0.5, 0.2, wideRace), middle];
  const start: Shot = { target: low, fov, position: around(low, Math.max(6, fit * 0.96), Math.PI + 0.62, 0.42), lift: 0.02 };
  const since = videoTime - timeline.intro;
  let shot = since < 0 ? start : mixShots(start, chase, (since - 0.9) / 2.2);

  const first = b.finishes[0]?.time;
  if (first != null && since > 0) {
    const wall: V3 = finishX === 0 ? [1.1, 0, middle] : [L - 1.1, 0, middle];
    // From the water side, so the blocks never hide the touch. Finishing at the
    // blocks means crossing to the other side of the race, so cut there.
    const yaw = finishX === 0 ? mix(0.62, 0.26, wideRace) : Math.PI + mix(0.5, 0.26, wideRace);
    // In slow motion, lean in on whoever is deciding it.
    const push = finishPush(timeline.slow, raceTime);
    const deciding = closeLanes(b);
    const decidingMiddle = (laneCenter(Math.min(...deciding)) + laneCenter(Math.max(...deciding))) / 2;
    const decidingAcross = (Math.max(...deciding) - Math.min(...deciding)) * LANE_W + 4;
    const wide: Shot = { target: wall, fov, position: around(wall, Math.max(6.4, fit * 1.06), yaw, 0.4), lift: 0.1, focus: wall, blur: 0.8 };
    const tight = fov - 7;
    const tightFit = decidingAcross / 2 / (Math.tan((tight * Math.PI) / 360) * (9 / 16));
    const leanAt: V3 = [wall[0], 0, decidingMiddle];
    const lean: Shot = {
      ...wide,
      target: leanAt,
      fov: tight,
      position: around(leanAt, Math.min(Math.max(6.4, fit * 1.06) * 0.84, Math.max(5.6, tightFit)), yaw, 0.36),
      focus: leanAt,
    };
    const close = push > 0 ? mixPlain(wide, lean, push) : wide;
    const into = raceTime - (first - 1.75);
    if (finishX === 0) shot = into > 0 ? close : shot;
    else shot = mixShots(shot, close, (into + 0.8) / 2.2);
    // Too close to call from above: cut to the wall for the touch itself.
    const toTouch = raceTime - first;
    if (timeline.slow && deciding.length > 1 && toTouch > -WALL_BEFORE && toTouch < WALL_AFTER && videoTime < timeline.raceEndsAt)
      shot = wallShot(b, deciding, finishX, raceTime);
    const after = videoTime - timeline.raceEndsAt;
    if (after > 0) {
      const rows = Math.min(6, b.finishes.length);
      const near: V3 = [finishX === 0 ? 0.5 : L - 0.5, 0.1, middle];
      const orbit: Shot = {
        target: near,
        fov,
        position: around(near, Math.max(4.6, fit * mix(0.9, 1.04, wideRace)), yaw - mix(0.09, 0.05, wideRace) * after, 0.27),
        lift: clamp(0.18 + rows * 0.08, 0, 0.62),
      };
      shot = mixShots(shot, orbit, after / 1.6);
    }
  }
  return shot;
}
