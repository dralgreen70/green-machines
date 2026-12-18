import type { SwimPose } from "./pose";

/**
 * Top-down swimmer drawn in centimetres: +x is the direction of travel,
 * y is across the lane. The caller translates, rotates, and scales.
 */
export interface SwimmerPalette {
  cap: string;
  skin: string;
  suit: string;
  accent: string;
}

type P = [number, number];

const WATER = "#1386bb";
const DEFAULT_SKIN = "#e5b48f";

export function palette(cap: string, ghost: boolean): SwimmerPalette {
  if (ghost) return { cap: "#f0f9ff", skin: "#e0f2fe", suit: "#bae6fd", accent: "#f0f9ff" };
  return { cap, skin: DEFAULT_SKIN, suit: "#0f172a", accent: cap };
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Blend a colour toward pool water; `amount` 0 keeps it, 1 is all water. */
export function submerge(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const [wr, wg, wb] = hexToRgb(WATER);
  const k = Math.max(0, Math.min(1, amount));
  return `rgb(${Math.round(r + (wr - r) * k)},${Math.round(g + (wg - g) * k)},${Math.round(b + (wb - b) * k)})`;
}

function shade(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const f = (c: number) =>
    Math.round(Math.max(0, Math.min(255, amount < 0 ? c * (1 + amount) : c + (255 - c) * amount)))
      .toString(16)
      .padStart(2, "0");
  return `#${f(r)}${f(g)}${f(b)}`;
}

function limb(ctx: CanvasRenderingContext2D, pts: P[], width: number, color: string): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}

function dot(ctx: CanvasRenderingContext2D, [x, y]: P, rx: number, ry: number, color: string, rot = 0): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  ctx.fill();
}

function ease(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

interface Arm {
  hand: P;
  elbow: P;
  above: boolean;
}

const SHOULDER_Y = 21;

function shoulder(side: number): P {
  return [2, side * SHOULDER_Y];
}

function bend(a: P, b: P, side: number, out: number, back = 0): P {
  return [(a[0] + b[0]) / 2 - back, (a[1] + b[1]) / 2 + side * out];
}

function freeArm(p: number, side: number): Arm {
  const s = shoulder(side);
  if (p < 0.56) {
    const t = p / 0.56;
    const hand: P = [lerp(80, -46, ease(t)), side * (15 - 9 * Math.sin(Math.PI * t))];
    return { hand, elbow: bend(s, hand, side, 9 * Math.sin(Math.PI * t) + 3), above: false };
  }
  const t = (p - 0.56) / 0.44;
  const hand: P = [lerp(-46, 80, t), side * (24 + 15 * Math.sin(Math.PI * t))];
  return { hand, elbow: bend(s, hand, side, 14 + 16 * Math.sin(Math.PI * t), 10 * Math.sin(Math.PI * t)), above: true };
}

function backArm(p: number, side: number): Arm {
  const s = shoulder(side);
  if (p < 0.5) {
    const a = (Math.PI * p) / 0.5;
    const hand: P = [2 + 72 * Math.cos(a), side * (SHOULDER_Y + 28 * Math.sin(a))];
    return { hand, elbow: bend(s, hand, side, 6 * Math.sin(a)), above: false };
  }
  const t = (p - 0.5) / 0.5;
  const hand: P = [2 - 72 * Math.cos(Math.PI * t), side * (SHOULDER_Y + 3)];
  return { hand, elbow: bend(s, hand, side, 1), above: true };
}

function flyArm(p: number, side: number): Arm {
  const s = shoulder(side);
  if (p < 0.45) {
    const t = p / 0.45;
    const hand: P = [lerp(80, -42, ease(t)), side * (22 - 13 * Math.sin(Math.PI * t))];
    return { hand, elbow: bend(s, hand, side, 10 * Math.sin(Math.PI * t) + 4), above: false };
  }
  const t = (p - 0.45) / 0.55;
  const a = Math.PI * (1 - ease(t));
  const hand: P = [2 + 74 * Math.cos(a), side * (SHOULDER_Y + 52 * Math.sin(a))];
  return { hand, elbow: bend(s, hand, side, 4), above: true };
}

function breastArm(p: number, side: number): Arm {
  const s = shoulder(side);
  let hand: P;
  if (p < 0.32) {
    const t = p / 0.32;
    hand = [lerp(84, 30, ease(t)), side * (8 + 40 * Math.sin(Math.PI * t))];
  } else if (p < 0.5) {
    const t = ease((p - 0.32) / 0.18);
    hand = [lerp(30, 86, t), side * lerp(10, 6, t)];
  } else {
    hand = [86, side * 6];
  }
  return { hand, elbow: bend(s, hand, side, p < 0.32 ? 10 : 4), above: false };
}

interface Legs {
  knee: P;
  foot: P;
}

function legs(pose: SwimPose, side: number): Legs {
  const p = pose.phase;
  if (pose.mode === "underwater" || pose.mode === "dive") {
    const wave = pose.mode === "underwater" ? Math.sin(pose.elapsed * 9) * 2 : 0;
    return { knee: [-78, side * 7], foot: [-114 + wave, side * 5] };
  }
  switch (pose.stroke) {
    case "breaststroke": {
      if (p < 0.25 || p >= 0.62) return { knee: [-80, side * 9], foot: [-114, side * 5] };
      if (p < 0.45) {
        const t = ease((p - 0.25) / 0.2);
        return { knee: [lerp(-80, -66, t), side * lerp(9, 24, t)], foot: [lerp(-114, -82, t), side * lerp(5, 30, t)] };
      }
      const t = ease((p - 0.45) / 0.17);
      return {
        knee: [lerp(-66, -80, t), side * lerp(24, 10, t)],
        foot: [lerp(-82, -114, t), side * (lerp(30, 5, t) + 14 * Math.sin(Math.PI * t))],
      };
    }
    case "butterfly": {
      const whip = Math.sin(p * Math.PI * 4) * 4;
      return { knee: [-78, side * 7], foot: [-112 + whip, side * 5] };
    }
    default: {
      const flutter = Math.sin(p * Math.PI * 6 + (side > 0 ? 0 : Math.PI));
      return { knee: [-79, side * (9 + flutter)], foot: [-113 + flutter * 3, side * (7 + flutter * 2.5)] };
    }
  }
}

function torsoPath(ctx: CanvasRenderingContext2D, width: number, length = 1): void {
  const w = width;
  const hip = -50 * length;
  ctx.beginPath();
  ctx.moveTo(12, -w * 0.45);
  ctx.quadraticCurveTo(8, -w, -6, -w * 0.98);
  ctx.quadraticCurveTo(-30 * length, -w * 0.66, hip, -w * 0.74);
  ctx.quadraticCurveTo(hip - 9, 0, hip, w * 0.74);
  ctx.quadraticCurveTo(-30 * length, w * 0.66, -6, w * 0.98);
  ctx.quadraticCurveTo(8, w, 12, w * 0.45);
  ctx.closePath();
}

function drawHead(
  ctx: CanvasRenderingContext2D,
  pose: SwimPose,
  pal: SwimmerPalette,
  under: number,
  forward = 0
): void {
  const faceUp = pose.stroke === "backstroke" && pose.mode !== "finished";
  const breathing =
    pose.mode === "surface" &&
    pose.stroke === "freestyle" &&
    Math.floor(pose.along / 2) % 2 === 0 &&
    pose.phase > 0.5 &&
    pose.phase < 0.78;
  const hx = 21 + forward;
  const hy = breathing ? 3 : 0;
  // Neck.
  dot(ctx, [12 + forward * 0.5, 0], 7, 7.5, submerge(shade(pal.skin, -0.12), under));
  if (faceUp) {
    dot(ctx, [hx + 2, hy], 12, 10, submerge(pal.skin, under));
    dot(ctx, [hx + 9, hy - 4.2], 3.2, 2.6, "#0f172a");
    dot(ctx, [hx + 9, hy + 4.2], 3.2, 2.6, "#0f172a");
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(hx + 2, hy, 12.5, 10.5, 0, 0, Math.PI * 2);
    ctx.clip();
    dot(ctx, [hx - 6, hy], 10, 12, submerge(pal.cap, under));
    ctx.restore();
    return;
  }
  const capGrad = ctx.createRadialGradient(hx - 2, hy - 4, 1, hx, hy, 13);
  capGrad.addColorStop(0, submerge(shade(pal.cap, 0.45), under));
  capGrad.addColorStop(0.45, submerge(pal.cap, under));
  capGrad.addColorStop(1, submerge(shade(pal.cap, -0.35), under));
  ctx.fillStyle = capGrad;
  ctx.beginPath();
  ctx.ellipse(hx, hy, 13.5, 10.8, 0, 0, Math.PI * 2);
  ctx.fill();
  // Goggle strap.
  limb(ctx, [[hx - 3, hy - 10.4], [hx - 4.5, hy], [hx - 3, hy + 10.4]], 1.8, "rgba(15,23,42,0.75)");
  if (breathing) {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(hx, hy, 13.5, 10.8, 0, 0, Math.PI * 2);
    ctx.clip();
    dot(ctx, [hx + 6, hy + 9], 9, 6, pal.skin);
    dot(ctx, [hx + 9, hy + 6.5], 2.6, 2, "#0f172a");
    ctx.restore();
  }
}

/** Shadow on the pool floor, drawn in screen space before the swimmer. */
export function drawSwimmerShadow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  scale: number,
  pose: SwimPose,
  alpha: number
): void {
  const lift = pose.mode === "dive" ? 2.4 : pose.mode === "finished" ? 0.7 : 1 - pose.depth * 0.6;
  const off = 26 * scale * lift;
  ctx.save();
  ctx.translate(x + off, y + off);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  ctx.globalAlpha *= alpha * (pose.mode === "dive" ? 0.12 : 0.2);
  ctx.fillStyle = "#03253f";
  if (pose.mode === "finished") {
    dot(ctx, [0, 0], 18, 40, "#03253f");
  } else {
    dot(ctx, [-22, 0], 64, 19, "#03253f");
    dot(ctx, [55, 0], 30, 10, "#03253f");
  }
  ctx.restore();
}

export function drawSwimmer(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  scale: number,
  pose: SwimPose,
  pal: SwimmerPalette,
  ghost: boolean
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  const grow = pose.mode === "dive" ? 1.12 - 0.12 * (pose.elapsed / 0.72) : 1;
  ctx.scale(scale * grow, scale * grow);
  if (ghost) ctx.globalAlpha *= 0.42;

  const depth = pose.mode === "underwater" ? pose.depth : pose.mode === "flip" ? 0.3 : 0;
  const under = ghost ? 0 : 0.18 + depth * 0.42;
  const top = ghost ? 0 : depth * 0.42;
  if (pose.mode === "underwater") ctx.globalAlpha *= 1 - depth * 0.3;

  const skinUnder = submerge(pal.skin, under);
  const skinTop = submerge(pal.skin, top);
  const legColor = submerge(shade(pal.skin, -0.08), under);

  if (pose.mode === "finished") {
    drawFinished(ctx, pal, ghost);
    ctx.restore();
    return;
  }

  if (pose.mode === "flip") {
    drawFlip(ctx, pose, pal, under);
    ctx.restore();
    return;
  }

  // Legs.
  for (const side of [-1, 1]) {
    const { knee, foot } = legs(pose, side);
    const hip: P = [-46, side * 9];
    limb(ctx, [hip, knee], 13, legColor);
    limb(ctx, [knee, foot], 9.5, legColor);
    dot(ctx, foot, 7, 4, legColor, side * 0.2);
  }

  // Arms.
  const arms: Arm[] = [];
  const streamline = pose.mode === "underwater" || pose.mode === "dive";
  for (const side of [-1, 1]) {
    if (streamline) {
      arms.push({ hand: [96, side * 3.5], elbow: [50, side * 9], above: pose.mode === "dive" });
      continue;
    }
    if (pose.mode === "touch") {
      const both = pose.stroke === "breaststroke" || pose.stroke === "butterfly";
      const lead = side === 1 || both;
      arms.push(
        lead
          ? { hand: [90, side * (both ? 8 : 6)], elbow: [48, side * 14], above: false }
          : { hand: [-40, side * 20], elbow: [-14, side * 24], above: false }
      );
      continue;
    }
    switch (pose.stroke) {
      case "backstroke":
        arms.push(backArm((pose.phase + (side === 1 ? 0 : 0.5)) % 1, side));
        break;
      case "butterfly":
        arms.push(flyArm(pose.phase, side));
        break;
      case "breaststroke":
        arms.push(breastArm(pose.phase, side));
        break;
      default:
        arms.push(freeArm((pose.phase + (side === 1 ? 0 : 0.5)) % 1, side));
    }
  }
  const drawArm = (arm: Arm, side: number) => {
    const color = arm.above ? skinTop : skinUnder;
    const s = shoulder(side);
    limb(ctx, [s, arm.elbow], 10.5, color);
    limb(ctx, [arm.elbow, arm.hand], 8.5, color);
    dot(ctx, arm.hand, 6.5, 4.6, color);
  };
  arms.forEach((arm, index) => {
    if (!arm.above) drawArm(arm, index === 0 ? -1 : 1);
  });

  // Torso with roll.
  const roll =
    pose.stroke === "freestyle" || pose.stroke === "backstroke"
      ? 0.84 + 0.16 * Math.abs(Math.cos(Math.PI * 2 * pose.phase))
      : 1;
  const breastLift = pose.stroke === "breaststroke" && pose.phase > 0.18 && pose.phase < 0.42 ? 4 : 0;
  ctx.save();
  ctx.translate(breastLift, 0);
  torsoPath(ctx, 23 * roll);
  ctx.fillStyle = submerge(pal.skin, top + 0.06);
  ctx.fill();
  ctx.save();
  torsoPath(ctx, 23 * roll);
  ctx.clip();
  ctx.fillStyle = submerge(pal.suit, top);
  ctx.fillRect(-62, -30, pose.stroke === "backstroke" ? 66 : 52, 60);
  if (!ghost) {
    ctx.fillStyle = submerge(pal.accent, top);
    ctx.fillRect(-62, -30 * roll, 52, 3.2);
    ctx.fillRect(-62, 27 * roll, 52, 3.2);
    // Spine shading.
    const spine = ctx.createLinearGradient(0, -24, 0, 24);
    spine.addColorStop(0, "rgba(0,0,0,0.18)");
    spine.addColorStop(0.5, "rgba(255,255,255,0.10)");
    spine.addColorStop(1, "rgba(0,0,0,0.22)");
    ctx.fillStyle = spine;
    ctx.fillRect(-62, -30, 80, 60);
  }
  ctx.restore();
  drawHead(ctx, pose, pal, top, pose.stroke === "breaststroke" ? breastLift : 0);
  ctx.restore();

  arms.forEach((arm, index) => {
    if (arm.above) drawArm(arm, index === 0 ? -1 : 1);
  });

  if (ghost) {
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = "rgba(240,249,255,0.85)";
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(-10, 0, 108, 34, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawFlip(ctx: CanvasRenderingContext2D, pose: SwimPose, pal: SwimmerPalette, under: number): void {
  const k = Math.max(0, Math.min(1, pose.tuck));
  const skin = submerge(pal.skin, under);
  // Legs swing over the top as the body tucks.
  const footX = lerp(-112, 20, ease(k));
  for (const side of [-1, 1]) {
    const knee: P = [lerp(-78, -24, ease(k)), side * (9 + 10 * k)];
    limb(ctx, [[-42 + 20 * k, side * 9], knee, [footX, side * 7]], 11, skin);
  }
  ctx.save();
  ctx.scale(1 - 0.35 * k, 1);
  torsoPath(ctx, 23);
  ctx.fillStyle = submerge(pal.suit, under);
  ctx.fill();
  ctx.restore();
  for (const side of [-1, 1]) {
    limb(ctx, [shoulder(side), [-20, side * 26], [-44, side * 20]], 9.5, skin);
  }
  drawHead(ctx, { ...pose, mode: "underwater", stroke: "freestyle" }, pal, under, -6 * k);
}

function drawFinished(ctx: CanvasRenderingContext2D, pal: SwimmerPalette, ghost: boolean): void {
  // Upright at the wall: body below the surface, shoulders and arms on top.
  dot(ctx, [-26, 0], 30, 18, submerge(pal.suit, ghost ? 0 : 0.55));
  for (const side of [-1, 1]) {
    limb(ctx, [[0, side * 18], [10, side * 46], [24, side * 66]], 9.5, submerge(pal.skin, ghost ? 0 : 0.05));
    dot(ctx, [26, side * 68], 6.5, 5, submerge(pal.skin, ghost ? 0 : 0.05));
  }
  dot(ctx, [-2, 0], 13, 25, submerge(pal.skin, ghost ? 0 : 0.08));
  dot(ctx, [-4, 0], 11, 21, submerge(pal.suit, ghost ? 0 : 0.08));
  const capGrad = ctx.createRadialGradient(-2, -4, 1, 0, 0, 14);
  capGrad.addColorStop(0, shade(pal.cap, 0.45));
  capGrad.addColorStop(0.5, pal.cap);
  capGrad.addColorStop(1, shade(pal.cap, -0.35));
  ctx.fillStyle = capGrad;
  ctx.beginPath();
  ctx.ellipse(4, 0, 12.5, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  if (!ghost) {
    dot(ctx, [13, -4.2], 3, 2.4, "#0f172a");
    dot(ctx, [13, 4.2], 3, 2.4, "#0f172a");
  }
}
