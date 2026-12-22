import type { CrowdMood, FinishFlash } from "./drama";
import type { HallBoard } from "./hallBoard";
import type { CutLine, ProjectedSwimmer } from "../project";
import { turnStyle } from "../events";
import type { Course } from "../types";
import { drawPoolBase, drawPoolSurface } from "./pool";
import {
  DIVE_SECONDS,
  hash01,
  poseFor,
  underwaterDistance,
  type SwimPose,
} from "./pose";
import { roundRect } from "./shapes";
import { drawSprite, foamSprite } from "./textures";
import { drawSwimmer, drawSwimmerShadow, palette } from "./swimmer";
import type { View } from "./view";

export interface SceneInput {
  swimmers: ProjectedSwimmer[];
  cuts: CutLine[];
  poolLength: number;
  course: Course;
  /** Seconds for water motion (wall clock in the studio, race clock in exports). */
  waterTime: number;
  /** Final place by lane index, shown once a swimmer finishes. */
  places?: Map<number, number>;
  labels?: "chips" | "none";
  /** 3D only: 0 standing on the blocks, 1 set for the start. */
  ready?: number;
  /** 3D only: how the stands react. */
  crowd?: CrowdMood;
  /** 3D only: what the scoreboard in the hall says. */
  board?: HallBoard;
  /** 3D only: light across the wall at the first touch. */
  flash?: FinishFlash | null;
  /** 3D only: show places over finished swimmers (default yes). */
  medals?: boolean;
}

interface Placed {
  poolLength: number;
  swimmer: ProjectedSwimmer;
  pose: SwimPose;
  laneY: number;
  worldX: number;
  speed: number;
}

const MEDALS = ["#facc15", "#e2e8f0", "#f59e0b"];

/** How far a touching hand reaches in front of the body origin, in sprite units. */
const TOUCH_REACH = 96;
/** Where the resting swimmer's hands sit in front of the body origin, in sprite units. */
const REST_REACH = 34;

/**
 * Place swimmers along the pool. A swimmer's distance is where their hand
 * meets the wall at the touch, so near a touch wall the body eases back by
 * the length of the reach and the fingertips never pass the wall.
 * `unitsPerSprite` converts sprite units to pool units for this view.
 */
function place(swimmers: ProjectedSwimmer[], poolLength: number, unitsPerSprite: number): Placed[] {
  const realLanes = new Set(
    swimmers.filter((s) => !s.ghost).map((s) => s.laneIndex),
  );
  const reach = TOUCH_REACH * unitsPerSprite;
  const rest = Math.max(0.42, REST_REACH * unitsPerSprite);
  const zone = reach + 1;
  return swimmers.map((swimmer) => {
    const pose = poseFor(swimmer.progress, poolLength);
    const shared = swimmer.ghost && realLanes.has(swimmer.laneIndex);
    const laneY = swimmer.laneIndex + 0.5 + (shared ? 0.24 : 0);
    let worldX = pose.worldX;
    const { progress } = swimmer;
    if (pose.mode === "finished") {
      // Glide in from the touch to resting against the wall.
      const settle = Math.min(1, Math.max(0, (progress.elapsed - swimmer.finalTime) / 0.5));
      const back = reach + (rest - reach) * (1 - Math.pow(1 - settle, 2));
      worldX = pose.heading === 1 ? poolLength - back : back;
    } else if (pose.mode !== "flip" && pose.mode !== "dive") {
      const lengths = Math.max(1, Math.round(progress.totalDistance / Math.max(poolLength, 1)));
      const touchWall = progress.lengthIndex >= lengths - 1 || turnStyle(pose.stroke) === "touch";
      const remaining = poolLength - pose.along;
      if (touchWall && remaining < zone) {
        worldX -= pose.heading * reach * (1 - remaining / zone);
      }
    }
    const speed = Math.max(
      0.6,
      swimmer.progress.totalDistance / Math.max(1, swimmer.finalTime),
    );
    return { swimmer, pose, laneY, worldX, speed, poolLength };
  });
}

function foamAt(
  ctx: CanvasRenderingContext2D,
  view: View,
  item: Placed,
  along: number,
  lateral: number,
  sizeUnits: number,
  alpha: number,
  poolLength: number,
): void {
  if (alpha <= 0.01 || along < 0 || along > poolLength) return;
  const x = item.pose.heading === 1 ? along : poolLength - along;
  if (!view.visibleX(x, 1.5)) return;
  const [sx, sy] = view.pt(x, item.laneY + lateral);
  drawSprite(
    ctx,
    foamSprite(),
    sx,
    sy,
    sizeUnits * view.spriteScale * 100,
    alpha,
  );
}

function drawWater(
  ctx: CanvasRenderingContext2D,
  view: View,
  item: Placed,
  poolLength: number,
): void {
  const { pose, swimmer, speed } = item;
  const lane = swimmer.laneIndex;
  const along = pose.along;
  const uw = underwaterDistance(pose.stroke);
  const sprite = foamSprite();
  if (!sprite) return;

  if (swimmer.ghost) return;

  // Dive entry splash.
  if (swimmer.progress.lengthIndex === 0) {
    const age = pose.elapsed - DIVE_SECONDS;
    if (age > 0 && age < 1.5) {
      const entry = speed * DIVE_SECONDS * 0.95;
      for (let i = 0; i < 9; i += 1) {
        const a = entry + (hash01(i, lane, 1) - 0.4) * 1.1;
        const l = (hash01(i, lane, 2) - 0.5) * 0.3 * (0.6 + age);
        foamAt(
          ctx,
          view,
          item,
          a,
          l,
          0.35 + age * 0.55,
          0.85 * Math.pow(1 - age / 1.5, 1.4),
          poolLength,
        );
      }
    }
  }

  // Breakout burst where they surface.
  if (pose.mode === "surface" || pose.mode === "touch") {
    const age = (along - uw) / speed;
    if (age >= 0 && age < 1.1) {
      for (let i = 0; i < 6; i += 1) {
        const a =
          uw + (hash01(i, lane, swimmer.progress.lengthIndex + 7) - 0.5) * 0.8;
        const l = (hash01(i, lane, 9) - 0.5) * 0.22;
        foamAt(
          ctx,
          view,
          item,
          a,
          l,
          0.3 + age * 0.4,
          0.7 * (1 - age / 1.1),
          poolLength,
        );
      }
    }
  }

  // Wall splash through a turn and just after it.
  if (pose.mode === "flip" && pose.tuck > 0.35) {
    for (let i = 0; i < 6; i += 1) {
      const a = poolLength - 0.25 - hash01(i, lane, 11) * 0.6;
      const l = (hash01(i, lane, 12) - 0.5) * 0.3;
      foamAt(
        ctx,
        view,
        item,
        a,
        l,
        0.3 + pose.tuck * 0.35,
        0.7 * pose.tuck,
        poolLength,
      );
    }
  }
  if (
    swimmer.progress.lengthIndex > 0 &&
    pose.mode === "underwater" &&
    along < 1.6
  ) {
    const fade = 1 - along / 1.6;
    for (let i = 0; i < 5; i += 1) {
      const a = 0.25 + hash01(i, lane, 13) * 0.5;
      const l = (hash01(i, lane, 14) - 0.5) * 0.3;
      foamAt(ctx, view, item, a, l, 0.55, 0.55 * fade, poolLength);
    }
  }

  // Bubbles while underwater.
  if (pose.mode === "underwater" || pose.mode === "flip") {
    const step = 0.22;
    const top = Math.floor((along - 0.9) / step);
    for (let g = top; g > top - 8; g -= 1) {
      const a = g * step;
      if (a < 0) break;
      const age = (along - a) / speed;
      if (age > 0.9) continue;
      const l = (hash01(g, lane, 21) - 0.5) * 0.12;
      foamAt(
        ctx,
        view,
        item,
        a,
        l,
        0.09 + hash01(g, lane, 22) * 0.08,
        0.55 * (1 - age / 0.9),
        poolLength,
      );
    }
  }

  // Kick whitewater and V wake at the surface.
  if (pose.mode === "surface" || pose.mode === "touch") {
    const step = 0.26;
    const life = pose.stroke === "breaststroke" ? 0.7 : 1.5;
    const top = Math.floor((along - 1.05) / step);
    for (let g = top; g > top - 12; g -= 1) {
      const a = g * step;
      if (a < uw - 0.4) break;
      const age = (along - a) / speed;
      if (age > life) continue;
      const k = age / life;
      const jitter = (hash01(g, lane, 31) - 0.5) * 0.12;
      const spread = (hash01(g, lane, 32) > 0.5 ? 1 : -1) * k * 0.12;
      const strength =
        pose.stroke === "breaststroke"
          ? 0.35
          : pose.stroke === "butterfly"
            ? 0.6
            : 0.75;
      foamAt(
        ctx,
        view,
        item,
        a,
        jitter + spread,
        0.26 + k * 0.5,
        strength * Math.pow(1 - k, 1.3),
        poolLength,
      );
    }
    // Hand entries.
    const entries =
      pose.stroke === "freestyle" || pose.stroke === "backstroke"
        ? [pose.phase, (pose.phase + 0.5) % 1]
        : pose.stroke === "butterfly"
          ? [pose.phase, pose.phase]
          : [];
    entries.forEach((p, index) => {
      if (p > 0.14) return;
      const side = index === 0 ? 1 : -1;
      const lateral = side * (pose.stroke === "butterfly" ? 0.09 : 0.06);
      foamAt(
        ctx,
        view,
        item,
        along + 0.78 - p * 2,
        lateral,
        0.24 + p * 1.4,
        0.75 * (1 - p / 0.14),
        poolLength,
      );
    });
    // Bow wave.
    foamAt(ctx, view, item, along + 0.42, 0.05, 0.2, 0.35, poolLength);
    foamAt(ctx, view, item, along + 0.42, -0.05, 0.2, 0.35, poolLength);
  }

  // Finish touch splash.
  if (pose.mode === "finished") {
    const age = pose.elapsed - swimmer.finalTime;
    if (age < 1.2) {
      for (let i = 0; i < 7; i += 1) {
        const a = poolLength - 0.2 - hash01(i, lane, 41) * 0.7;
        const l = (hash01(i, lane, 42) - 0.5) * 0.34;
        foamAt(
          ctx,
          view,
          item,
          a,
          l,
          0.35 + age * 0.4,
          0.8 * (1 - age / 1.2),
          poolLength,
        );
      }
    }
  }
}

function drawWake(
  ctx: CanvasRenderingContext2D,
  view: View,
  item: Placed,
  poolLength: number,
): void {
  const { pose } = item;
  if (pose.mode !== "surface") return;
  const behind = Math.min(
    3.2,
    pose.along - underwaterDistance(pose.stroke) + 0.6,
  );
  if (behind <= 0.4) return;
  const at = (along: number, lateral: number) =>
    view.pt(
      item.pose.heading === 1 ? along : poolLength - along,
      item.laneY + lateral,
    );
  const [hx, hy] = at(pose.along + 0.3, 0);
  ctx.save();
  ctx.lineCap = "round";
  for (const side of [-1, 1]) {
    const [mx, my] = at(pose.along - behind * 0.5, side * 0.2);
    const [ex, ey] = at(pose.along - behind, side * 0.36);
    const grad = ctx.createLinearGradient(hx, hy, ex, ey);
    grad.addColorStop(
      0,
      `rgba(255,255,255,${item.swimmer.ghost ? 0.18 : 0.32})`,
    );
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.strokeStyle = grad;
    ctx.lineWidth = Math.max(1, view.spriteScale * 7);
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.stroke();
  }
  ctx.restore();
}

function drawFinishRipples(
  ctx: CanvasRenderingContext2D,
  view: View,
  item: Placed,
): void {
  if (item.pose.mode !== "finished" || item.swimmer.ghost) return;
  const age = item.pose.elapsed - item.swimmer.finalTime;
  const [sx, sy] = view.pt(item.worldX, item.laneY);
  ctx.save();
  for (let ring = 0; ring < 3; ring += 1) {
    const t = ((age + ring * 0.6) % 1.8) / 1.8;
    const r = (25 + t * 95) * view.spriteScale;
    ctx.strokeStyle = `rgba(255,255,255,${0.35 * (1 - t)})`;
    ctx.lineWidth = Math.max(1, view.spriteScale * 4);
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawCut(
  ctx: CanvasRenderingContext2D,
  view: View,
  cut: CutLine,
  poolLength: number,
  part: "line" | "label",
): void {
  const x = cut.fraction * poolLength;
  if (!view.visibleX(x, 0.5)) return;
  const y0 = Math.max(-0.3, view.box.y0);
  const y1 = Math.min(10.3, view.box.y1);
  const [ax, ay] = view.pt(x, y0);
  const [bx, by] = view.pt(x, y1);
  ctx.save();
  if (part === "line") {
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(250,204,21,0.25)";
    ctx.lineWidth = Math.max(6, view.spriteScale * 34);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.strokeStyle = "#facc15";
    ctx.lineWidth = Math.max(2, view.spriteScale * 9);
    ctx.stroke();
    ctx.restore();
    return;
  }
  const fontPx = Math.max(10, Math.min(30, view.spriteScale * 52));
  ctx.font = `800 ${fontPx}px system-ui, sans-serif`;
  const label = cut.label.toUpperCase();
  const width = ctx.measureText(label).width + fontPx * 0.9;
  const vertical = view.orientation === "vertical";
  const lx = vertical ? ax + 8 : ax - width / 2;
  const ly = vertical ? ay - fontPx * 1.7 : ay + 4;
  ctx.fillStyle = "#facc15";
  roundRect(ctx, lx, ly, width, fontPx * 1.45, fontPx * 0.35);
  ctx.fill();
  ctx.fillStyle = "#1c1917";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, lx + width / 2, ly + fontPx * 0.75);
  ctx.restore();
}

function drawChip(
  ctx: CanvasRenderingContext2D,
  view: View,
  item: Placed,
  place: number | undefined,
): void {
  const { swimmer, pose } = item;
  const fontPx = Math.max(9, Math.min(28, view.spriteScale * 48));
  if (pose.mode === "finished") {
    // At the wall, names would collide across lanes: show only the place.
    if (swimmer.ghost || place == null) return;
    const [mx, my] = view.pt(item.worldX - pose.heading * 1.1, item.laneY);
    const r = fontPx * 0.95;
    ctx.save();
    ctx.shadowColor = "rgba(2,6,23,0.45)";
    ctx.shadowBlur = fontPx * 0.5;
    ctx.fillStyle = MEDALS[place - 1] ?? "#e2e8f0";
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#0f172a";
    ctx.font = `900 ${fontPx * 1.1}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(place), mx, my + 1);
    ctx.restore();
    return;
  }
  // A ghost sharing a lane sits further back so the two chips don't overlap.
  const back = swimmer.ghost && item.laneY % 1 !== 0.5 ? 3.4 : 2.1;
  const chipX = Math.max(0.8, Math.min(item.poolLength - 0.8, item.worldX - pose.heading * back));
  const [cx, cy] = view.pt(chipX, item.laneY);
  ctx.save();
  ctx.font = `800 ${fontPx}px system-ui, sans-serif`;
  const text = swimmer.ghost ? swimmer.name : swimmer.name.toUpperCase();
  const textW = ctx.measureText(text).width;
  const width =
    textW + fontPx * 1.1 + (swimmer.ghost ? 0 : fontPx * 0.45);
  const height = fontPx * 1.55;
  const x = cx - width / 2;
  const y = cy - height / 2;
  ctx.shadowColor = "rgba(2,6,23,0.35)";
  ctx.shadowBlur = fontPx * 0.4;
  ctx.fillStyle = swimmer.ghost ? "rgba(15,23,42,0.45)" : "rgba(2,6,23,0.82)";
  roundRect(ctx, x, y, width, height, height / 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  if (swimmer.ghost) {
    ctx.strokeStyle = "rgba(240,249,255,0.75)";
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);
  } else {
    ctx.fillStyle = swimmer.color;
    ctx.beginPath();
    ctx.arc(x + height / 2, cy, fontPx * 0.32, 0, Math.PI * 2);
    ctx.fill();
  }
  const textX = x + fontPx * 0.55 + (swimmer.ghost ? 0 : fontPx * 0.45);
  ctx.fillStyle = swimmer.ghost ? "#e0f2fe" : "#f8fafc";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, textX, cy + 1);
  ctx.restore();
}

/** The full pool with swimmers, water effects, cut lines, and name chips. */
export function drawRaceScene(
  ctx: CanvasRenderingContext2D,
  view: View,
  input: SceneInput,
): void {
  const env = {
    poolLength: input.poolLength,
    course: input.course,
    time: input.waterTime,
  };
  const items = place(input.swimmers, input.poolLength, view.spriteScale / view.alongPx);
  const visible = items.filter((item) => view.visibleX(item.worldX, 3));
  const isUnder = (item: Placed) =>
    item.pose.mode === "underwater" || item.pose.mode === "flip";
  const ghostsLast = (a: Placed, b: Placed) =>
    Number(b.swimmer.ghost) - Number(a.swimmer.ghost);

  ctx.save();
  ctx.beginPath();
  ctx.rect(view.rect.x, view.rect.y, view.rect.width, view.rect.height);
  ctx.clip();

  drawPoolBase(ctx, view, env);

  const scale = view.spriteScale;
  for (const item of visible) {
    if (item.swimmer.ghost) continue;
    const [sx, sy] = view.pt(item.worldX, item.laneY);
    drawSwimmerShadow(
      ctx,
      sx,
      sy,
      view.angle(item.pose.heading),
      scale,
      item.pose,
      1,
    );
  }
  for (const item of [...visible].sort(ghostsLast).filter(isUnder)) {
    const [sx, sy] = view.pt(item.worldX, item.laneY);
    drawSwimmer(
      ctx,
      sx,
      sy,
      view.angle(item.pose.heading),
      scale,
      item.pose,
      palette(item.swimmer.color, item.swimmer.ghost),
      item.swimmer.ghost,
    );
  }

  for (const cut of input.cuts)
    drawCut(ctx, view, cut, input.poolLength, "line");
  drawPoolSurface(ctx, view, env);

  for (const item of visible) {
    drawWake(ctx, view, item, input.poolLength);
    drawFinishRipples(ctx, view, item);
  }
  for (const item of [...visible]
    .sort(ghostsLast)
    .filter((item) => !isUnder(item))) {
    const [sx, sy] = view.pt(item.worldX, item.laneY);
    drawSwimmer(
      ctx,
      sx,
      sy,
      view.angle(item.pose.heading),
      scale,
      item.pose,
      palette(item.swimmer.color, item.swimmer.ghost),
      item.swimmer.ghost,
    );
  }
  for (const item of visible) drawWater(ctx, view, item, input.poolLength);

  for (const cut of input.cuts)
    drawCut(ctx, view, cut, input.poolLength, "label");
  if (input.labels !== "none") {
    for (const item of visible)
      drawChip(ctx, view, item, input.places?.get(item.swimmer.laneIndex));
  }
  ctx.restore();
}
