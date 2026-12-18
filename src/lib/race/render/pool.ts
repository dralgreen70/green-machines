import type { Course } from "../types";
import { LANE_COUNT } from "./camera";
import { beadSprite, causticTile, drawSprite } from "./textures";
import type { View } from "./view";

export interface PoolEnv {
  poolLength: number;
  course: Course;
  /** Seconds, drives ripples and caustics. */
  time: number;
}

const WATER_Y0 = -0.32;
const WATER_Y1 = LANE_COUNT + 0.32;
const FLAG_COLORS = ["#ef4444", "#f8fafc", "#2563eb", "#f8fafc"];

/** Units across one lane (y is measured in lanes). */
const UNITS_PER_LANE = 2.5;

/** Deck, basin, water, floor markings, and caustics: everything under the swimmers. */
export function drawPoolBase(ctx: CanvasRenderingContext2D, view: View, env: PoolEnv): void {
  const L = env.poolLength;
  const { box } = view;

  ctx.save();
  view.applyWorld(ctx);

  // Deck.
  ctx.fillStyle = "#cfd8e0";
  ctx.fillRect(box.x0 - 1, box.y0 - 1, box.x1 - box.x0 + 2, box.y1 - box.y0 + 2);
  ctx.strokeStyle = "rgba(71,85,105,0.10)";
  ctx.lineWidth = 0.03;
  ctx.beginPath();
  for (let x = Math.floor(box.x0) - 1; x <= box.x1 + 1; x += 1) {
    ctx.moveTo(x, box.y0 - 1);
    ctx.lineTo(x, box.y1 + 1);
  }
  for (let y = Math.floor(box.y0 * 2) / 2 - 1; y <= box.y1 + 1; y += 0.4) {
    ctx.moveTo(box.x0 - 1, y);
    ctx.lineTo(box.x1 + 1, y);
  }
  ctx.stroke();

  // Coping and gutter.
  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(-0.42, WATER_Y0 - 0.2, L + 0.84, WATER_Y1 - WATER_Y0 + 0.4);
  ctx.fillStyle = "#334155";
  ctx.fillRect(-0.1, WATER_Y0 - 0.09, L + 0.2, WATER_Y1 - WATER_Y0 + 0.18);

  // Water body.
  const water = ctx.createLinearGradient(0, WATER_Y0, 0, WATER_Y1);
  water.addColorStop(0, "#1fa7d6");
  water.addColorStop(0.5, "#1594c8");
  water.addColorStop(1, "#1b9fd0");
  ctx.fillStyle = water;
  ctx.fillRect(0, WATER_Y0, L, WATER_Y1 - WATER_Y0);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, WATER_Y0, L, WATER_Y1 - WATER_Y0);
  ctx.clip();

  // Floor tiles.
  ctx.strokeStyle = "rgba(3,52,92,0.12)";
  ctx.lineWidth = 0.025;
  ctx.beginPath();
  const x0 = Math.max(0, Math.floor(box.x0));
  const x1 = Math.min(L, Math.ceil(box.x1));
  for (let x = x0; x <= x1; x += 0.5) {
    ctx.moveTo(x, WATER_Y0);
    ctx.lineTo(x, WATER_Y1);
  }
  for (let y = WATER_Y0; y <= WATER_Y1; y += 0.2) {
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
  }
  ctx.stroke();

  // Lane lines on the floor, with T-ends and wall targets.
  const lineHalf = 0.13 / UNITS_PER_LANE;
  const tHalf = 0.5 / UNITS_PER_LANE;
  for (let pass = 0; pass < 2; pass += 1) {
    ctx.fillStyle = pass === 0 ? "rgba(8,30,70,0.16)" : "rgba(8,30,70,0.5)";
    const grow = pass === 0 ? 0.05 : 0;
    for (let lane = 0; lane < LANE_COUNT; lane += 1) {
      const cy = lane + 0.5;
      ctx.fillRect(2 - grow, cy - lineHalf - grow / 2, L - 4 + grow * 2, lineHalf * 2 + grow);
      ctx.fillRect(2 - 0.13 - grow, cy - tHalf - grow / 2, 0.26 + grow * 2, tHalf * 2 + grow);
      ctx.fillRect(L - 2 - 0.13 - grow, cy - tHalf - grow / 2, 0.26 + grow * 2, tHalf * 2 + grow);
      ctx.fillRect(0, cy - lineHalf, 0.55, lineHalf * 2);
      ctx.fillRect(L - 0.55, cy - lineHalf, 0.55, lineHalf * 2);
    }
  }

  // Caustics.
  const tile = causticTile();
  if (tile && typeof DOMMatrix !== "undefined") {
    const pattern = ctx.createPattern(tile as CanvasImageSource, "repeat");
    if (pattern) {
      const layers = [
        { size: 3.4, dx: 0.28, dy: 0.09, alpha: 0.2 },
        { size: 2.3, dx: -0.17, dy: 0.13, alpha: 0.13 },
      ];
      ctx.globalCompositeOperation = "screen";
      for (const layer of layers) {
        const px = layer.size / 192;
        pattern.setTransform(
          new DOMMatrix()
            .translate(env.time * layer.dx, (env.time * layer.dy) / UNITS_PER_LANE)
            .scale(px, px / UNITS_PER_LANE)
        );
        ctx.globalAlpha = layer.alpha;
        ctx.fillStyle = pattern;
        ctx.fillRect(Math.max(0, box.x0 - 1), WATER_Y0, Math.min(L, box.x1 + 1) - Math.max(0, box.x0 - 1), WATER_Y1 - WATER_Y0);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    }
  }
  ctx.restore();
  ctx.restore();
}

/** Surface sheen, lane ropes, flags, touchpads, blocks: everything over underwater swimmers. */
export function drawPoolSurface(ctx: CanvasRenderingContext2D, view: View, env: PoolEnv): void {
  const L = env.poolLength;
  const t = env.time;

  // Gentle moving sheen.
  ctx.save();
  view.applyWorld(ctx);
  ctx.beginPath();
  ctx.rect(0, WATER_Y0, L, WATER_Y1 - WATER_Y0);
  ctx.clip();
  ctx.globalCompositeOperation = "screen";
  for (let band = 0; band < 9; band += 1) {
    const base = WATER_Y0 + ((band + 0.5) * (WATER_Y1 - WATER_Y0)) / 9;
    ctx.beginPath();
    for (let x = Math.max(0, view.box.x0 - 1); x <= Math.min(L, view.box.x1 + 1); x += 0.4) {
      const y = base + Math.sin(x * 0.55 + t * 1.3 + band * 1.7) * 0.08 + Math.sin(x * 0.21 - t * 0.7 + band) * 0.05;
      if (x <= Math.max(0, view.box.x0 - 1)) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(255,255,255,${0.035 + (band % 3) * 0.015})`;
    ctx.lineWidth = 0.05;
    ctx.stroke();
  }
  ctx.globalCompositeOperation = "source-over";

  // Touchpads.
  for (let lane = 0; lane < LANE_COUNT; lane += 1) {
    for (const x of [0, L - 0.1]) {
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(x, lane + 0.06, 0.1, 0.88);
      ctx.fillStyle = "#facc15";
      ctx.fillRect(x === 0 ? 0.075 : L - 0.1, lane + 0.06, 0.025, 0.88);
    }
  }
  ctx.restore();

  drawRopes(ctx, view, env);
  drawFlags(ctx, view, 5, t);
  drawFlags(ctx, view, L - 5, t);
  drawBlocks(ctx, view, env);
}

function ropeColor(rope: number, x: number, L: number, index: number, course: Course): string {
  if (x < 5 || x > L - 5) return index % 4 === 3 ? "#f8fafc" : "#dc2626";
  if (course === "LCM" && (Math.abs(x - 15) < 0.5 || Math.abs(x - (L - 15)) < 0.5)) return "#dc2626";
  const outer = rope === 0 || rope === LANE_COUNT;
  if (index % 3 === 2) return outer ? "#facc15" : "#f8fafc";
  if (outer) return "#16a34a";
  return rope % 2 === 0 ? "#2563eb" : "#16a34a";
}

function drawRopes(ctx: CanvasRenderingContext2D, view: View, env: PoolEnv): void {
  const L = env.poolLength;
  const spacing = 0.32;
  const beadPx = Math.min(view.lanePx * 0.13, view.alongPx * spacing * 1.05);
  const xStart = Math.max(0.15, view.box.x0 - 1);
  const xEnd = Math.min(L - 0.15, view.box.x1 + 1);
  const first = Math.ceil(xStart / spacing);
  const last = Math.floor(xEnd / spacing);
  for (let rope = 0; rope <= LANE_COUNT; rope += 1) {
    if (rope < view.box.y0 - 0.5 || rope > view.box.y1 + 0.5) continue;
    const sway = (x: number) => Math.sin(x * 0.7 + env.time * 1.4 + rope * 1.3) * 0.012;
    // Cable and its shadow.
    ctx.save();
    ctx.lineCap = "round";
    for (const shadow of [true, false]) {
      ctx.beginPath();
      for (let i = first; i <= last; i += 2) {
        const x = i * spacing;
        const [sx, sy] = view.pt(x, rope + sway(x));
        const ox = shadow ? Math.max(1, beadPx * 0.35) : 0;
        if (i === first) ctx.moveTo(sx + ox, sy + ox);
        else ctx.lineTo(sx + ox, sy + ox);
      }
      ctx.strokeStyle = shadow ? "rgba(2,32,60,0.28)" : "rgba(15,23,42,0.55)";
      ctx.lineWidth = shadow ? Math.max(1.5, beadPx * 0.8) : Math.max(1, beadPx * 0.18);
      ctx.stroke();
    }
    ctx.restore();
    if (beadPx < 2.2) continue;
    for (let i = first; i <= last; i += 1) {
      const x = i * spacing;
      const [sx, sy] = view.pt(x, rope + sway(x));
      drawSprite(ctx, beadSprite(ropeColor(rope, x, L, i, env.course)), sx, sy, beadPx);
    }
  }
}

function drawFlags(ctx: CanvasRenderingContext2D, view: View, x: number, time: number): void {
  if (!view.visibleX(x, 0.5)) return;
  const across = view.orientation === "horizontal";
  const size = Math.max(3, Math.min(view.lanePx * 0.13, 22));
  const pennants = Math.round((LANE_COUNT + 0.8) / 0.25);
  for (const shadow of [true, false]) {
    const off = shadow ? size * 0.7 : 0;
    const [ax, ay] = view.pt(x, -0.45);
    const [bx, by] = view.pt(x, LANE_COUNT + 0.45);
    ctx.strokeStyle = shadow ? "rgba(2,32,60,0.12)" : "rgba(30,41,59,0.8)";
    ctx.lineWidth = Math.max(0.8, size * 0.08);
    ctx.beginPath();
    ctx.moveTo(ax + off, ay + off);
    ctx.lineTo(bx + off, by + off);
    ctx.stroke();
    for (let i = 0; i < pennants; i += 1) {
      const y = -0.4 + i * 0.25;
      const [px, py] = view.pt(x, y);
      const [qx, qy] = view.pt(x, y + 0.2);
      const flutter = Math.sin(time * 3 + i * 0.9) * 0.18 * size;
      // Pennants hang toward the near wall in this overhead view.
      const tipX = across ? (px + qx) / 2 - size * 0.9 : (px + qx) / 2 + flutter * 0.2;
      const tipY = across ? (py + qy) / 2 + flutter * 0.2 : (py + qy) / 2 + size * 0.9;
      ctx.beginPath();
      ctx.moveTo(px + off, py + off);
      ctx.lineTo(qx + off, qy + off);
      ctx.lineTo(tipX + off, tipY + off);
      ctx.closePath();
      ctx.fillStyle = shadow ? "rgba(2,32,60,0.1)" : FLAG_COLORS[i % FLAG_COLORS.length]!;
      ctx.fill();
    }
  }
}

function drawBlocks(ctx: CanvasRenderingContext2D, view: View, env: PoolEnv): void {
  const L = env.poolLength;
  const showStart = view.visibleX(-0.6, 1);
  const showFar = view.visibleX(L + 0.8, 1);
  if (!showStart && !showFar) return;
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let lane = 0; lane < LANE_COUNT; lane += 1) {
    const cy = lane + 0.5;
    if (cy < view.box.y0 - 1 || cy > view.box.y1 + 1) continue;
    if (showStart) {
      // Block: shadow, base, angled platform with grip, number plate.
      const corners = (x0: number, x1: number, half: number) =>
        [view.pt(x0, cy - half), view.pt(x1, cy - half), view.pt(x1, cy + half), view.pt(x0, cy + half)];
      const poly = (pts: Array<[number, number]>, fill: string | CanvasGradient, dx = 0, dy = 0) => {
        ctx.beginPath();
        pts.forEach(([px, py], i) => (i ? ctx.lineTo(px + dx, py + dy) : ctx.moveTo(px + dx, py + dy)));
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      };
      const shadowOff = Math.max(2, view.lanePx * 0.05);
      poly(corners(-1.05, -0.08, 0.27), "rgba(15,23,42,0.25)", shadowOff, shadowOff);
      poly(corners(-1.05, -0.08, 0.26), "#475569");
      const [gx0, gy0] = view.pt(-1.0, cy);
      const [gx1, gy1] = view.pt(-0.12, cy);
      const grad = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
      grad.addColorStop(0, "#94a3b8");
      grad.addColorStop(1, "#e2e8f0");
      poly(corners(-0.98, -0.14, 0.22), grad);
      poly(corners(-1.05, -0.88, 0.26), "#0f2744");
      const [nx, ny] = view.pt(-0.965, cy);
      const fontPx = Math.max(7, Math.min(view.lanePx * 0.3, view.alongPx * 0.16 * 1.6));
      ctx.font = `800 ${fontPx}px system-ui, sans-serif`;
      ctx.fillStyle = "#f8fafc";
      ctx.save();
      ctx.translate(nx, ny);
      if (view.orientation === "horizontal") ctx.rotate(-Math.PI / 2);
      ctx.fillText(String(lane + 1), 0, 0);
      ctx.restore();
    }
    if (showFar) {
      const [fx, fy] = view.pt(L + 0.85, cy);
      const fontPx = Math.max(8, Math.min(view.lanePx * 0.34, 44));
      ctx.font = `800 ${fontPx}px system-ui, sans-serif`;
      ctx.fillStyle = "rgba(30,41,59,0.55)";
      ctx.fillText(String(lane + 1), fx, fy);
    }
  }
  ctx.restore();
}
