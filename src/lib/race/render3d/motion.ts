import { strokeForLength, turnStyle } from "../events";
import type { ProjectedSwimmer } from "../project";
import type { Stroke } from "../types";
import { strokeLength, underwaterDistance } from "../render/pose";

/**
 * Where every part of a swimmer is at one instant, worked out only from the
 * race clock. No randomness and no history, so scrubbing, the live view and
 * the exported video always agree.
 *
 * Body space (metres): +x toward the head, +y out of the back, +z to the
 * swimmer's right. World space: x along the pool, y up (0 is the water
 * surface), z across the lanes.
 */
export type V3 = [number, number, number];

export interface ArmPose {
  /** Wrist relative to the shoulder, in chest space; z points outward. */
  wrist: V3;
  /** Which way the elbow points; z points outward. */
  pole: V3;
  /** Forearm twist in radians, turning the palm toward the feet. */
  twist: number;
  /** Wrist bend; positive curls the hand toward the palm side. */
  bend: number;
  /** Hand shape: 1 firm and slightly spread to press on the water, -1 loose, 0 flat. */
  grip?: number;
  /** Hand fixed to a point in the pool (block edge, wall), with a 0..1 weight. */
  plant?: { x: number; y: number; w: number };
}

export interface LegPose {
  /** Ankle relative to the hip, in pelvis space; z points outward. */
  ankle: V3;
  /** 0 is a pointed foot, 1.4 is flat on a surface. */
  flex: number;
  /** Outward knee, for the breaststroke kick. */
  kneeOut: number;
  plant?: { x: number; y: number; w: number };
}

export interface BodyPose {
  /** Hip position in the world (x) and height above the water (y). */
  x: number;
  y: number;
  yaw: number;
  pitch: number;
  roll: number;
  /** Upper back bend relative to the hips; positive lifts the chest. */
  spine: number;
  headPitch: number;
  /** Twist through the spine: shoulders relative to hips. */
  wind: number;
  /** 0 dry on the block, 1 soaked. */
  wet: number;
  headRoll: number;
  arms: [ArmPose, ArmPose];
  legs: [LegPose, LegPose];
  heading: 1 | -1;
  stroke: Stroke;
  /** 0..1, how much the swimmer is stroking at the surface. */
  stroking: number;
}

export const SHOULDER_X = 0.46;
export const HEAD_X = 0.66;
/** Hip to fingertip with the arm stretched overhead. */
export const REACH = 1.17;
/** Hip distance from the wall with the feet planted and knees bent. */
const PLANTED = 0.42;
export const BLOCK_TOP = 0.72;
export const ENTRY_SECONDS = 1.05;
const TURN_ZONE = 1.5;

export const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
export const smooth = (v: number) => {
  const t = clamp(v);
  return t * t * (3 - 2 * t);
};
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mix3 = (a: V3, b: V3, t: number): V3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const bump = (v: number, from: number, to: number) =>
  v <= from || v >= to ? 0 : Math.sin((Math.PI * (v - from)) / (to - from)) ** 2;
const smoothMax = (a: number, b: number, k: number) => {
  const h = clamp(0.5 + (0.5 * (a - b)) / k);
  return mix(b, a, h) + k * h * (1 - h);
};

type Key = [number, ...number[]];

/** Smooth curve through keyframes; `loop` wraps from 1 back to 0. */
export function curve(keys: Key[], at: number, loop = false): number[] {
  const n = keys.length;
  const key = (i: number): Key => {
    if (!loop) return keys[clamp(i, 0, n - 1)]!;
    const wrap = Math.floor(i / n);
    const k = keys[((i % n) + n) % n]!;
    return [k[0] + wrap, ...k.slice(1)] as Key;
  };
  if (!loop && at <= keys[0]![0]) return keys[0]!.slice(1);
  if (!loop && at >= keys[n - 1]![0]) return keys[n - 1]!.slice(1);
  let i = loop ? -1 : 0;
  while (key(i + 1)[0] <= at) i += 1;
  const [p0, p1, p2, p3] = [key(i - 1), key(i), key(i + 1), key(i + 2)];
  const span = p2[0] - p1[0];
  const t = (at - p1[0]) / span;
  const t2 = t * t;
  const t3 = t2 * t;
  return p1.slice(1).map((_, c) => {
    const j = c + 1;
    const m1 = p2[0] > p0[0] ? ((p2[j]! - p0[j]!) / (p2[0] - p0[0])) * span : 0;
    const m2 = p3[0] > p1[0] ? ((p3[j]! - p1[j]!) / (p3[0] - p1[0])) * span : 0;
    return (
      (2 * t3 - 3 * t2 + 1) * p1[j]! + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[j]! + (t3 - t2) * m2
    );
  });
}

/* ---------- Arm paths: [phase, x, y, z] of the wrist from the shoulder ---------- */

const FREE: Key[] = [
  [0, 0.52, -0.05, 0],
  [0.12, 0.49, -0.15, 0.02],
  [0.25, 0.3, -0.36, 0.05],
  [0.38, 0, -0.43, 0],
  [0.5, -0.3, -0.33, 0],
  [0.58, -0.46, -0.1, 0.04],
  [0.68, -0.3, 0.1, 0.15],
  [0.8, 0.03, 0.2, 0.2],
  [0.91, 0.33, 0.12, 0.09],
];
const BACK: Key[] = [
  [0, 0.52, 0.02, 0.04],
  [0.12, 0.38, 0.12, 0.28],
  [0.25, 0.02, 0.1, 0.41],
  [0.38, -0.3, 0.04, 0.3],
  [0.5, -0.5, 0, 0.05],
  [0.62, -0.35, -0.38, 0.03],
  [0.75, 0, -0.52, 0],
  [0.88, 0.36, -0.37, 0],
];
const FLY: Key[] = [
  [0, 0.5, -0.05, 0.05],
  [0.15, 0.42, -0.22, 0.14],
  [0.28, 0.1, -0.42, 0],
  [0.4, -0.32, -0.3, -0.03],
  [0.47, -0.47, -0.08, 0.06],
  [0.58, -0.3, 0.09, 0.38],
  [0.72, 0.04, 0.13, 0.5],
  [0.86, 0.37, 0.05, 0.3],
];
const BREAST: Key[] = [
  [0, 0.52, -0.03, -0.1],
  [0.12, 0.43, -0.07, 0.24],
  [0.22, 0.22, -0.2, 0.32],
  [0.31, 0.14, -0.27, 0.02],
  [0.4, 0.34, -0.14, -0.1],
  [0.5, 0.52, -0.03, -0.11],
  [0.75, 0.52, -0.03, -0.11],
];

const STREAMLINE: ArmPose = { wrist: [0.51, 0.03, -0.125], pole: [0, 0.2, 1], twist: 0, bend: 0 };
const AT_SIDES: ArmPose = { wrist: [-0.51, -0.02, 0.05], pole: [0, 0.6, 1], twist: 0.6, bend: 0 };

function blendArm(a: ArmPose, b: ArmPose, t: number): ArmPose {
  if (t <= 0) return a;
  if (t >= 1) return b;
  // Halfway between overhead and the hips the straight line runs through the
  // shoulder, so push the hand out in front of the body.
  const wrist = mix3(a.wrist, b.wrist, t);
  const chord = Math.hypot(a.wrist[0] - b.wrist[0], a.wrist[1] - b.wrist[1], a.wrist[2] - b.wrist[2]);
  const out = Math.max(0, chord - 0.45) * Math.sin(Math.PI * t);
  wrist[1] -= out * 0.55;
  wrist[2] += out * 0.35;
  return { wrist, pole: mix3(a.pole, b.pole, t), twist: mix(a.twist, b.twist, t), bend: mix(a.bend, b.bend, t), grip: mix(a.grip ?? 0, b.grip ?? 0, t), plant: b.plant ?? a.plant };
}

function strokeArm(stroke: Stroke, p: number): ArmPose {
  const path = stroke === "backstroke" ? BACK : stroke === "butterfly" ? FLY : stroke === "breaststroke" ? BREAST : FREE;
  const wrist = curve(path, p, true) as V3;
  switch (stroke) {
    case "backstroke": {
      const pull = bump(p, 0, 0.5);
      return { wrist, pole: [-0.6 * pull, 0.6, 0.4], twist: 0.9 * pull, bend: 0.12 * bump(p, 0, 0.24), grip: bump(p, -0.06, 0.52) - 0.8 * bump(p, 0.54, 0.96) };
    }
    case "butterfly": {
      const rec = bump(p, 0.45, 1);
      return { wrist, pole: [-0.2, 0.4 + rec, 1 - rec], twist: 1.3 * bump(p, 0.04, 0.48), bend: 0.35 * bump(p, 0.5, 0.95) + 0.2 * bump(p, 0.03, 0.27), grip: bump(p, 0, 0.48) - bump(p, 0.5, 0.96) };
    }
    case "breaststroke":
      return { wrist, pole: [0, 0.4, 1], twist: 0.9 * bump(p, 0.02, 0.36), bend: 0.18 * bump(p, 0.02, 0.24), grip: bump(p, 0, 0.36) };
    default: {
      const rec = bump(p, 0.54, 1);
      return { wrist, pole: [-0.15 * rec, 0.45 + rec * 0.75, 1 - 0.2 * rec], twist: 1.4 * bump(p, 0.04, 0.6), bend: 0.4 * rec - 0.15 * bump(p, 0.45, 0.62) + 0.22 * bump(p, 0.03, 0.27), grip: bump(p, 0, 0.56) - rec };
    }
  }
}

const LEG = 0.795;
const leg = (y: number, tuck = 0, z = 0.015): LegPose => ({
  ankle: [-Math.sqrt(Math.max(0.01, LEG * LEG * (1 - tuck) ** 2 - y * y)), y, z],
  flex: 0,
  kneeOut: 0,
});

function blendLeg(a: LegPose, b: LegPose, t: number): LegPose {
  if (t <= 0) return a;
  if (t >= 1) return b;
  return {
    ankle: mix3(a.ankle, b.ankle, t),
    flex: mix(a.flex, b.flex, t),
    kneeOut: mix(a.kneeOut, b.kneeOut, t),
    plant: b.plant ?? a.plant,
  };
}

function flutter(angle: number): LegPose {
  const y = -0.06 + 0.095 * Math.sin(angle);
  return leg(y, 0.02 + 0.03 * Math.max(0, Math.cos(angle)));
}

function dolphin(angle: number, amount: number): LegPose {
  return leg(-0.03 + 0.17 * amount * Math.sin(angle), 0.015 + 0.075 * amount * Math.max(0, Math.cos(angle)));
}

const BREAST_KICK: Key[] = [
  [0, -0.79, 0, 0.01, 0, 0],
  [0.24, -0.79, 0, 0.01, 0, 0],
  [0.4, -0.36, 0.14, 0.05, 0.9, 0.75],
  [0.47, -0.4, 0.1, 0.22, 1.35, 0.8],
  [0.56, -0.64, 0.02, 0.27, 0.8, 0.4],
  [0.66, -0.79, 0, 0.02, 0, 0],
  [0.95, -0.79, 0, 0.01, 0, 0],
];

function strokeLegs(stroke: Stroke, p: number, elapsed: number): [LegPose, LegPose] {
  if (stroke === "breaststroke") {
    const [x, y, z, flex, kneeOut] = curve(BREAST_KICK, p, true) as [number, number, number, number, number];
    const one: LegPose = { ankle: [x, y, Math.max(0, z)], flex: Math.max(0, flex), kneeOut: Math.max(0, kneeOut) };
    return [one, { ...one }];
  }
  if (stroke === "butterfly") {
    const one = dolphin(p * Math.PI * 4 + 0.4, 0.85);
    return [one, { ...one }];
  }
  const beat = elapsed * Math.PI * 2 * 2.1;
  return [flutter(beat), flutter(beat + Math.PI)];
}

/** Average pace over the race, pool units per second. */
export function paceOf(s: ProjectedSwimmer): number {
  return Math.max(0.5, s.progress.totalDistance / Math.max(1, s.finalTime));
}

/** Where the hands meet the water off the block. */
export function entryX(pace: number): number {
  return clamp(1.3 + 0.6 * pace, 1.7, 2.6);
}

export interface MotionOptions {
  /** 0 standing on the block, 1 set in "take your marks". */
  ready?: number;
  /** Finishing place, once known; first place celebrates. */
  place?: number;
}

export function bodyPose(s: ProjectedSwimmer, L: number, options: MotionOptions = {}): BodyPose {
  const { progress } = s;
  const t = progress.elapsed;
  const lengths = Math.max(1, Math.round(progress.totalDistance / L));
  const index = progress.lengthIndex;
  const heading: 1 | -1 = index % 2 === 0 ? 1 : -1;
  const stroke = progress.strokeNow;
  const a = clamp(progress.withinLength * L, 0, L);
  const r = L - a;
  const last = index >= lengths - 1;
  const pace = paceOf(s);
  const uw = underwaterDistance(stroke);
  const backstroke = stroke === "backstroke";
  const homeYaw = heading === 1 ? 0 : Math.PI;
  const cycle = progress.distance / strokeLength(stroke);
  const p = ((cycle % 1) + 1) % 1;

  /* ---- Swimming at the surface ---- */
  let y = -0.09;
  let pitch = 0.03;
  let roll = backstroke ? Math.PI : 0;
  let spine = 0;
  let headPitch = 0;
  let headRoll = 0;
  let sway = 0;
  const arms: [ArmPose, ArmPose] =
    stroke === "butterfly" || stroke === "breaststroke"
      ? [strokeArm(stroke, p), strokeArm(stroke, p)]
      : [strokeArm(stroke, p), strokeArm(stroke, (p + 0.5) % 1)];
  let legs = strokeLegs(stroke, p, t);
  switch (stroke) {
    case "backstroke":
      sway = 0.5 * Math.cos(2 * Math.PI * (p - 0.75));
      headRoll = -sway;
      headPitch = -0.12;
      y = -0.12;
      break;
    case "butterfly": {
      const lift = bump(p, 0.22, 0.86);
      const press = bump(p, -0.12, 0.26) + bump(p, 0.88, 1.26);
      pitch = 0.05 + 0.2 * lift - 0.14 * press;
      spine = 0.24 * lift - 0.12 * press;
      headPitch = 0.55 * bump(p, 0.26, 0.72) - 0.2 * press;
      y = -0.15 + 0.05 * Math.cos(p * Math.PI * 4);
      break;
    }
    case "breaststroke": {
      const lift = bump(p, 0.08, 0.56);
      pitch = 0.34 * lift;
      spine = 0.42 * lift;
      headPitch = 0.2 * lift - 0.12 * (1 - lift);
      y = -0.17 - 0.07 * lift;
      break;
    }
    default: {
      sway = -0.55 * Math.cos(2 * Math.PI * (p - 0.78));
      // Breathe to the right every other cycle; otherwise the head stays still.
      const breath = Math.floor(cycle) % 2 === 0 ? bump(p, 0.52, 0.94) : 0;
      headRoll = -sway - 0.95 * breath + sway * 0.55 * breath;
      headPitch = 0.12;
      y = -0.085;
    }
  }
  const stroking = smooth((a - (uw - 0.5)) / 1.0);

  /* ---- Underwater off the wall ---- */
  if (stroking < 1) {
    const dive = 1 - stroking;
    const kick = t * Math.PI * 2 * 2.3;
    const kicking = smooth((a - 0.9) / 0.8);
    let glideArm: ArmPose = STREAMLINE;
    let under: LegPose = dolphin(kick, 0.95 * kicking);
    let wave = 0.09 * kicking * Math.sin(kick + 1.9);
    if (stroke === "breaststroke") {
      // One pullout: hands to the hips, then slide forward again.
      const out = smooth((a - 1.3) / 0.7) * (1 - smooth((a - 2.6) / 1.0));
      glideArm = blendArm(STREAMLINE, AT_SIDES, out);
      under = dolphin(kick, 0.8 * bump(a, 1.1, 2.1));
      wave = 0;
    }
    const rise = smooth((a - (uw - 2.4)) / 2.4);
    const depth = mix(-0.66, y, rise);
    y = mix(y, depth, 1 - smooth((a - uw) / 0.4));
    pitch = mix(pitch, wave + 0.24 * bump(a, uw - 2.8, uw + 0.4), dive);
    spine = mix(spine, -wave * 1.6, dive);
    headPitch = mix(headPitch, -0.1, dive);
    headRoll *= stroking;
    sway *= stroking;
    arms[0] = blendArm(glideArm, arms[0], stroking);
    arms[1] = blendArm(glideArm, arms[1], stroking);
    legs = [blendLeg(under, legs[0], stroking), blendLeg(under, legs[1], stroking)];
  }

  /** Hip distance from the wall this length started at. */
  let hip = a - HEAD_X;
  let yaw = homeYaw;

  /* ---- Coming off a turn ---- */
  if (index > 0) {
    const before = strokeForLength(s.stroke, index - 1, lengths);
    const wall = heading === 1 ? 0 : L;
    if (turnStyle(before) === "flip") {
      hip = mix(PLANTED + 0.5 * a, a - HEAD_X, smooth(a / 3));
      if (!backstroke) roll = Math.PI * (1 - smooth((a - 0.35) / 2.6));
      const push = 1 - smooth(a / 1.0);
      const foot: LegPose = { ankle: [-0.4, -0.1, 0.03], flex: 1.3, kneeOut: 0.15, plant: { x: wall, y: -0.62, w: push } };
      const w = 1 - smooth((a - 0.75) / 0.5);
      legs = [blendLeg(legs[0], foot, w), blendLeg(legs[1], foot, w)];
      y = mix(-0.6, y, smooth(a / 1.2));
    } else {
      // Two-hand touch: drop a shoulder, swing the feet in, push off.
      const spin = smooth(a / 0.8);
      const away = mix(REACH, PLANTED, spin);
      hip = mix(away + 0.5 * Math.max(0, a - 0.5), a - HEAD_X, smooth((a - 0.7) / 2.4));
      yaw = homeYaw - Math.PI * (1 - spin);
      const mid = Math.sin(Math.PI * spin);
      pitch = mix(0.03, pitch, spin) + 0.85 * mid;
      const side = backstroke ? Math.PI * spin : 0;
      roll = side + (backstroke ? 0 : 1.1 * bump(a, 0.25, 2.6));
      y = mix(-0.14 - 0.12 * mid, mix(-0.6, y, smooth((a - 0.8) / 1)), smooth((a - 0.35) / 0.75));
      const tuck = smooth(a / 0.45) * (1 - smooth((a - 0.9) / 0.6));
      const tucked: LegPose = {
        ankle: [-0.3, -0.24, 0.03],
        flex: 1.2,
        kneeOut: 0.2,
        plant: { x: wall, y: -0.55, w: smooth((a - 0.55) / 0.3) * (1 - smooth((a - 0.9) / 0.5)) },
      };
      legs = [blendLeg(legs[0], tucked, tuck), blendLeg(legs[1], tucked, tuck)];
      const arm: ArmPose = { wrist: [0.12, -0.28, 0.08], pole: [0, 0.2, 1], twist: 0, bend: 0 };
      const reachOut: ArmPose = { wrist: [0.52, 0, 0], pole: [0, 0.3, 1], twist: 0, bend: 0 };
      const first = blendArm(reachOut, arm, smooth(a / 0.4));
      const settle = smooth((a - 0.55) / 0.5);
      // Hand the arms back to the glide and then the stroke for the rest of the length.
      arms[0] = blendArm(first, arms[0], settle);
      arms[1] = blendArm(first, arms[1], settle);
    }
  }

  /* ---- Into the wall ---- */
  if (!progress.finished && r < 3) {
    if (!last && turnStyle(stroke) === "flip") {
      if (backstroke) roll = Math.PI * (1 - smooth((2.9 - r) / 1.3));
      if (r < TURN_ZONE) {
        const k = 1 - r / TURN_ZONE;
        hip = L - mix(PLANTED, r + HEAD_X, smooth(r / TURN_ZONE));
        const over = smooth((k - 0.12) / 0.86);
        pitch = mix(pitch, 0, smooth(k / 0.2)) - Math.PI * over;
        spine = mix(spine, -0.75 * Math.sin(Math.PI * clamp(over)), smooth(k / 0.3));
        headPitch = mix(headPitch, -0.7 * Math.sin(Math.PI * over), smooth(k / 0.3));
        y = mix(y, -0.6, smooth(k)) + 0.18 * Math.sin(Math.PI * over);
        sway *= 1 - smooth(k / 0.25);
        headRoll *= 1 - smooth(k / 0.25);
        const tuck = smooth((k - 0.1) / 0.4);
        const ball: LegPose = {
          ankle: [mix(-0.24, -0.4, smooth((k - 0.7) / 0.3)), mix(-0.3, -0.1, smooth((k - 0.7) / 0.3)), 0.03],
          flex: 1.3 * smooth((k - 0.6) / 0.3),
          kneeOut: 0.15,
          plant: { x: heading === 1 ? L : 0, y: -0.62, w: smooth((k - 0.86) / 0.14) },
        };
        legs = [blendLeg(legs[0], ball, tuck), blendLeg(legs[1], ball, tuck)];
        const w = smooth(k / 0.3);
        const back = smooth((k - 0.55) / 0.45);
        const turning = blendArm(AT_SIDES, STREAMLINE, back);
        arms[0] = blendArm(arms[0], turning, w);
        arms[1] = blendArm(arms[1], turning, w);
      }
    } else if (r < 1.8) {
      hip = L - (r + mix(REACH, HEAD_X, smooth(r / 1.8)));
      const w = smooth((1.35 - r) / 1.0);
      const reachOut: ArmPose = { wrist: [0.525, backstroke ? 0.02 : 0, -0.02], pole: [0, 0.3, 1], twist: 0, bend: 0 };
      const both = turnStyle(stroke) === "touch";
      arms[0] = blendArm(arms[0], reachOut, w);
      arms[1] = blendArm(arms[1], both ? reachOut : AT_SIDES, w);
      pitch = mix(pitch, 0.03, w);
      spine *= 1 - w;
      sway = mix(sway, both ? 0 : backstroke ? 0.3 : -0.3, w);
      headPitch = mix(headPitch, 0.1, w);
    }
  }

  let x = heading === 1 ? hip : L - hip;
  // Hips roll less than shoulders; the difference winds the spine.
  roll += sway * 0.72;
  const wind = sway * 0.42;
  const wet = index > 0 || progress.finished ? 1 : smooth((t - ENTRY_SECONDS) / 0.25);

  /* ---- Start ---- */
  if (index === 0 && !progress.finished && a < uw + 1) {
    const E = entryX(pace);
    const linear = a - HEAD_X;
    if (backstroke) {
      const keys: Key[] = [
        [0.18, 0.36, -0.12, 0.75],
        [0.42, 0.62, 0.02, 0.6],
        [0.65, 1.15, 0.14, 0.15],
        [0.95, 1.85, -0.2, -0.32],
        [1.4, 2.5, -0.62, -0.05],
      ];
      const [kx, ky, kp] = curve(keys, t) as V3;
      const glide = kx + 0.7 * pace * (1 - Math.exp(-Math.max(0, t - 1.4) * 1.3));
      const own = 1 - smooth((t - 1.2) / 0.7);
      x = smoothMax(glide, linear, 0.5);
      y = mix(y, ky, own);
      pitch = mix(pitch, kp, own);
      const w = 1 - smooth((t - 0.2) / 0.4);
      const grip: ArmPose = { wrist: [0.2, -0.42, 0], pole: [0, 0.3, 1], twist: 0, bend: 0, plant: { x: 0.02, y: 0.34, w: 1 - smooth((t - 0.2) / 0.12) } };
      arms[0] = blendArm(arms[0], grip, w);
      arms[1] = blendArm(arms[1], grip, w);
      const feet: LegPose = { ankle: [-0.3, -0.25, 0.03], flex: 1.2, kneeOut: 0.1, plant: { x: 0.03, y: -0.2, w: 1 - smooth((t - 0.45) / 0.2) } };
      const f = 1 - smooth((t - 0.45) / 0.3);
      legs = [blendLeg(legs[0], feet, f), blendLeg(legs[1], feet, f)];
      headPitch = mix(headPitch, -0.25, own);
      spine = mix(spine, 0.3 * bump(t, 0.3, 1.1), own);
    } else {
      const ready = smooth(options.ready ?? 1);
      const idle = Math.sin(t * 2 + s.laneIndex) * 0;
      const keys: Key[] = [
        [0.2, -0.5, BLOCK_TOP + 0.68, -0.22],
        [0.42, -0.3, BLOCK_TOP + 0.66, -0.34],
        [0.62, 0.22, BLOCK_TOP + 0.62, 0.02],
        [0.84, 1.15, BLOCK_TOP + 0.36, -0.42],
        [ENTRY_SECONDS, E - 0.45, 0.42, -0.68],
        [1.25, E + 0.2, -0.28, -0.5],
        [1.6, E + 0.95, -0.78, -0.02],
      ];
      const [kx, ky, kp] = curve(keys, t) as V3;
      const glide = kx + 0.7 * pace * (1 - Math.exp(-Math.max(0, t - 1.6) * 1.3));
      const own = 1 - smooth((t - 1.3) / 0.8);
      x = mix(-0.5, smoothMax(glide, linear, 0.5), ready);
      y = mix(BLOCK_TOP + 0.88 + idle, mix(y, ky, own), ready);
      pitch = mix(1.52, mix(pitch, kp, own), ready);
      const crouch = 1 - smooth((t - 0.22) / 0.4);
      spine = mix(0, mix(spine, -0.42 * crouch, own), ready);
      headPitch = mix(-0.05, mix(headPitch, -0.35 * crouch - 0.1, own), ready);
      roll *= 1 - own;
      headRoll *= 1 - own;
      const set: ArmPose = {
        wrist: [0.3, -0.36, 0],
        pole: [-1, 0.5, 0.35],
        twist: 0, bend: 0,
        plant: { x: -0.05, y: BLOCK_TOP + 0.08, w: ready * (1 - smooth((t - 0.22) / 0.14)) },
      };
      const swing = smooth((t - 0.26) / 0.42);
      const relaxed: ArmPose = { ...AT_SIDES, wrist: [-0.515, -0.035, 0.055], pole: [0, 1, 0.45], twist: -1.2, bend: 0.1 };
      const arm = blendArm(relaxed, blendArm(set, STREAMLINE, swing), ready);
      arm.plant = set.plant;
      arms[0] = blendArm(arms[0], arm, own);
      arms[1] = blendArm(arms[1], arm, own);
      arms[0].plant = arms[1].plant = set.plant;
      const off = [smooth((t - 0.58) / 0.14), smooth((t - 0.44) / 0.18)] as const;
      const trail = smooth((t - 0.55) / 0.3);
      const at = [mix(-0.5, -0.2, ready), mix(-0.5, -0.56, ready)] as const;
      const stance = (i: 0 | 1): LegPose => ({
        ...blendLeg({ ankle: [-0.55, -0.35, 0.02], flex: 1.3, kneeOut: 0.05 }, leg(0.02), trail),
        plant: { x: at[i], y: BLOCK_TOP + 0.075, w: 1 - off[i] },
      });
      legs = [blendLeg(legs[0], stance(0), own), blendLeg(legs[1], stance(1), own)];
      legs[0].plant = stance(0).plant;
      legs[1].plant = stance(1).plant;
    }
  }

  /* ---- Finished: up on the wall ---- */
  if (progress.finished) {
    const age = Math.max(0, t - s.finalTime);
    const settle = smooth(age / 0.95);
    const wall = heading === 1 ? L : 0;
    const away = mix(REACH, 0.44, settle);
    x = wall - heading * away;
    y = mix(-0.12, -0.5 + 0.015 * Math.sin(age * 2.1 + s.laneIndex), settle);
    pitch = mix(0.03, 1.3, settle);
    roll = backstroke ? Math.PI * (1 - settle) : 0;
    spine = 0;
    headPitch = mix(0.1, -0.15, settle);
    headRoll = 0;
    const touch: ArmPose = { wrist: [0.525, 0, -0.02], pole: [0, 0.3, 1], twist: 0, bend: 0 };
    const hold: ArmPose = { wrist: [0.12, -0.34, 0.03], pole: [-0.5, 0, 1], twist: 0, bend: 0 };
    const both = turnStyle(stroke) === "touch";
    // Look for the scoreboard: roll around to lean back on the wall.
    const around = smooth((age - 1.25) / 1.0);
    yaw = homeYaw + Math.PI * around;
    pitch += 0.2 * around;
    headPitch += 0.2 * around;
    const lean: ArmPose = { wrist: [0.0, 0.1, 0.42], pole: [-0.6, 0.3, 0.6], twist: 0, bend: 0 };
    arms[0] = blendArm(blendArm(touch, hold, settle), lean, around);
    arms[1] = blendArm(blendArm(both ? touch : AT_SIDES, hold, settle), lean, around);
    if (options.place === 1 && !s.ghost) {
      const up = smooth((age - 1.9) / 0.4) * (1 - smooth((age - 6.2) / 0.6));
      const pump = 0.06 * Math.sin((age - 1.9) * 9) * up;
      arms[0] = blendArm(arms[0], { wrist: [0.47 + pump, -0.08, 0.14], pole: [0, 0.2, 1], twist: 0, bend: 0 }, up);
      y += 0.1 * up;
    }
    const tread = age * 5 + s.laneIndex;
    const hang = (o: number): LegPose => ({ ankle: [-0.7, -0.14 + 0.1 * Math.sin(tread + o), 0.05], flex: 0.3, kneeOut: 0.1 });
    legs = [blendLeg(leg(0.03), hang(0), settle), blendLeg(leg(-0.03), hang(Math.PI), settle)];
  }

  return { x, y, yaw, pitch, roll, spine, wind: progress.finished ? 0 : wind, wet, headPitch, headRoll, arms, legs, heading, stroke, stroking };
}
