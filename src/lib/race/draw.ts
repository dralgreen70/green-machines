import { formatTime } from "@/lib/utils";
import type { CutLine, ProjectedSwimmer } from "./project";
import { formatGap, strokeCycle, travelDirection, wallPhase } from "./timing";
import type { Course, Standing, WallPhase } from "./types";
import { turnStyle } from "./events";

export interface PoolRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PoolScene {
  swimmers: ProjectedSwimmer[];
  cuts: CutLine[];
  poolLength: number;
  course: Course;
  waterTime: number;
}

const SKIN = "#f3c7a3";
const SKIN_DEEP = "#e0b08c";
const FLAG_COLORS = ["#ef4444", "#f8fafc", "#2563eb", "#facc15", "#22c55e"];
const ROPE_PAIRS: Array<[string, string]> = [
  ["#ef4444", "#f8fafc"],
  ["#2563eb", "#facc15"],
  ["#16a34a", "#f8fafc"],
  ["#7c3aed", "#fb7185"],
];

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function drawRopes(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  pair: [string, string]
) {
  ctx.strokeStyle = "rgba(15, 23, 42, 0.35)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + width, y);
  ctx.stroke();
  const bead = 4;
  for (let cursor = x + 8, index = 0; cursor < x + width - 6; cursor += 12, index += 1) {
    ctx.fillStyle = index % 2 === 0 ? pair[0] : pair[1];
    ctx.beginPath();
    ctx.arc(cursor, y, bead, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(15,23,42,0.25)";
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }
}

function drawBackstrokeFlags(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  height: number
) {
  ctx.save();
  ctx.strokeStyle = "rgba(15, 23, 42, 0.75)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, y + 2);
  ctx.lineTo(x, y + height - 2);
  ctx.stroke();
  const span = Math.max(12, Math.min(18, height / 12));
  let colorIndex = 0;
  for (let cursor = y + 1; cursor < y + height - span; cursor += span) {
    ctx.fillStyle = FLAG_COLORS[colorIndex % FLAG_COLORS.length]!;
    colorIndex += 1;
    ctx.beginPath();
    ctx.moveTo(x - 8, cursor);
    ctx.lineTo(x + 8, cursor);
    ctx.lineTo(x, cursor + span - 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(15,23,42,0.35)";
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }
  ctx.restore();
}

function drawWake(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  direction: "left" | "right",
  color: string,
  phase: number
) {
  const sign = direction === "right" ? -1 : 1;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  for (let index = 1; index <= 4; index += 1) {
    const base = sign * (10 + index * 8);
    const wobble = Math.sin(phase * 8 + index) * 1.2;
    ctx.globalAlpha = 0.28 - index * 0.04;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + base * 0.35, y + wobble);
    ctx.quadraticCurveTo(
      x + base,
      y - (5 + index * 1.4),
      x + base + sign * 10,
      y - 1
    );
    ctx.moveTo(x + base * 0.35, y + wobble);
    ctx.quadraticCurveTo(
      x + base,
      y + (5 + index * 1.4),
      x + base + sign * 10,
      y + 1
    );
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(255,255,255,0.8)";
  for (let index = 0; index < 3; index += 1) {
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.arc(
      x + sign * (14 + index * 9),
      y + Math.sin(phase * 10 + index) * 4,
      1.3 + (index % 2),
      0,
      Math.PI * 2
    );
    ctx.fill();
  }
  ctx.restore();
}

function strokeArm(
  ctx: CanvasRenderingContext2D,
  angle: number,
  length: number,
  width: number,
  color: string
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(7, 0);
  ctx.lineTo(7 + Math.cos(angle) * length, Math.sin(angle) * length);
  ctx.stroke();
  ctx.restore();
}

function drawSwimmerSprite(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  swimmer: ProjectedSwimmer,
  wall: WallPhase,
  scale: number
) {
  const phase = strokeCycle(swimmer.progress.elapsed, swimmer.progress.strokeNow);
  const direction = travelDirection(swimmer.progress.lengthIndex);
  const activeStroke = swimmer.progress.strokeNow;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale((direction === "left" ? -1 : 1) * scale, scale);
  if (swimmer.ghost) ctx.globalAlpha = 0.48;

  if (wall === "turn" && turnStyle(activeStroke) === "flip") {
    ctx.fillStyle = swimmer.color;
    ctx.beginPath();
    ctx.ellipse(-2, 0, 11, 7, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = SKIN;
    ctx.beginPath();
    ctx.arc(6, -2, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  const reaching = wall === "approach" || wall === "finish" || wall === "turn";
  let bodyY = 0;
  if (activeStroke === "butterfly") bodyY = Math.sin(phase * Math.PI * 2) * 3.2;
  if (activeStroke === "breaststroke") bodyY = phase < 0.35 ? -2.2 : 0;
  ctx.translate(0, bodyY);

  ctx.fillStyle = "rgba(15,23,42,0.18)";
  ctx.beginPath();
  ctx.ellipse(0, 6, 16, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();

  const armColor = SKIN_DEEP;
  const armWidth = 2.4;
  if (reaching && turnStyle(activeStroke) === "touch") {
    strokeArm(ctx, -0.15, 16, armWidth, armColor);
    strokeArm(ctx, 0.15, 16, armWidth, armColor);
  } else if (activeStroke === "butterfly") {
    const fly = Math.sin(phase * Math.PI * 2);
    const angle = fly > 0 ? -1.15 * fly : 0.55 * fly;
    strokeArm(ctx, angle, 15, armWidth, armColor);
  } else if (activeStroke === "breaststroke") {
    const glide = phase < 0.42 ? phase / 0.42 : 1;
    const angle = 1.15 * (1 - glide) - 0.05;
    strokeArm(ctx, -angle, 11 + glide * 5, armWidth, armColor);
    strokeArm(ctx, angle, 11 + glide * 5, armWidth, armColor);
  } else {
    const lead = phase * Math.PI * 2;
    strokeArm(ctx, lead, 14, armWidth, armColor);
    strokeArm(ctx, lead + Math.PI, 13, armWidth, activeStroke === "backstroke" ? SKIN : armColor);
  }

  ctx.fillStyle = SKIN;
  ctx.beginPath();
  ctx.ellipse(-1, 1, 15, 4.6, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = swimmer.color;
  ctx.beginPath();
  ctx.arc(13, activeStroke === "backstroke" ? -1 : 0, 6.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = SKIN;
  ctx.beginPath();
  ctx.arc(15.2, activeStroke === "backstroke" ? -2.4 : 0.4, 3.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(16.4, activeStroke === "backstroke" ? -2.2 : 0.2, 1.5, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = SKIN_DEEP;
  ctx.lineWidth = 1.6;
  ctx.lineCap = "round";
  for (let kick = 0; kick < 3; kick += 1) {
    const kickY = Math.sin(phase * Math.PI * 2 * (activeStroke === "butterfly" ? 1 : 2) + kick) * 3.4;
    ctx.beginPath();
    ctx.moveTo(-12 - kick * 2, 1);
    ctx.lineTo(-16 - kick * 3, kickY);
    ctx.stroke();
  }

  if (swimmer.ghost) {
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = "#f8fafc";
    ctx.setLineDash([3, 2]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(-1, 1, 18, 8, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawPool(
  ctx: CanvasRenderingContext2D,
  rect: PoolRect,
  scene: PoolScene
) {
  const laneCount = 10;
  const deck = 8;
  const gutter = Math.max(28, rect.width * 0.045);
  const topPad = Math.max(22, rect.height * 0.06);
  const bottomPad = 16;
  const poolX = rect.x + gutter;
  const poolY = rect.y + topPad;
  const poolW = Math.max(40, rect.width - gutter * 2);
  const poolH = Math.max(40, rect.height - topPad - bottomPad);
  const laneH = poolH / laneCount;

  ctx.save();
  const deckGrad = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.height);
  deckGrad.addColorStop(0, "#e2e8f0");
  deckGrad.addColorStop(1, "#cbd5e1");
  ctx.fillStyle = deckGrad;
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

  roundRect(ctx, poolX - deck, poolY - deck, poolW + deck * 2, poolH + deck * 2, 8);
  ctx.fillStyle = "#94a3b8";
  ctx.fill();

  const water = ctx.createLinearGradient(poolX, poolY, poolX, poolY + poolH);
  water.addColorStop(0, "#38bdf8");
  water.addColorStop(0.45, "#0284c7");
  water.addColorStop(1, "#075985");
  ctx.fillStyle = water;
  ctx.fillRect(poolX, poolY, poolW, poolH);

  ctx.save();
  ctx.beginPath();
  ctx.rect(poolX, poolY, poolW, poolH);
  ctx.clip();
  for (let band = 0; band < 7; band += 1) {
    ctx.beginPath();
    const base = poolY + ((band + 0.5) * poolH) / 7;
    for (let x = poolX; x <= poolX + poolW; x += 8) {
      const wave =
        Math.sin(x * 0.03 + scene.waterTime * 1.6 + band) * 5 +
        Math.sin(x * 0.01 - scene.waterTime * 0.8 + band * 0.7) * 3;
      if (x === poolX) ctx.moveTo(x, base + wave);
      else ctx.lineTo(x, base + wave);
    }
    ctx.strokeStyle = `rgba(255,255,255,${0.05 + (band % 3) * 0.02})`;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();

  ctx.fillStyle = "#fbbf24";
  ctx.fillRect(poolX, poolY, 5, poolH);
  ctx.fillRect(poolX + poolW - 5, poolY, 5, poolH);
  ctx.fillStyle = "#0f2744";
  ctx.fillRect(poolX + 5, poolY, 7, poolH);
  ctx.fillRect(poolX + poolW - 12, poolY, 7, poolH);

  for (let lane = 0; lane <= laneCount; lane += 1) {
    const y = poolY + lane * laneH;
    drawRopes(ctx, poolX + 14, y, poolW - 28, ROPE_PAIRS[lane % ROPE_PAIRS.length]!);
  }

  const flagInset = Math.min(poolW * 0.45, (5 / Math.max(scene.poolLength, 1)) * poolW);
  drawBackstrokeFlags(ctx, poolX + flagInset, poolY, poolH);
  drawBackstrokeFlags(ctx, poolX + poolW - flagInset, poolY, poolH);

  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([10, 8]);
  ctx.beginPath();
  ctx.moveTo(poolX + poolW / 2, poolY + 4);
  ctx.lineTo(poolX + poolW / 2, poolY + poolH - 4);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = "#334155";
  ctx.font = `${Math.max(10, Math.round(laneH * 0.22))}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const marks = scene.course === "LCM" ? [0, 10, 25, 40, 50] : [0, 5, 10, 15, 20, 25];
  const unit = scene.course === "SCY" ? "y" : "m";
  for (const mark of marks) {
    if (mark > scene.poolLength) continue;
    const x = poolX + (mark / scene.poolLength) * poolW;
    ctx.fillText(`${mark}${mark === 0 || mark === scene.poolLength ? unit : ""}`, x, rect.y + topPad * 0.45);
  }

  for (let lane = 0; lane < laneCount; lane += 1) {
    const cy = poolY + lane * laneH + laneH / 2;
    const blockW = Math.min(22, gutter - 8);
    ctx.fillStyle = "#1e293b";
    roundRect(ctx, poolX - blockW - 8, cy - laneH * 0.28, blockW, laneH * 0.56, 3);
    ctx.fill();
    ctx.fillStyle = "#f8fafc";
    ctx.font = `700 ${Math.max(10, Math.round(laneH * 0.28))}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(lane + 1), poolX - blockW / 2 - 8, cy);
    ctx.fillStyle = "#334155";
    ctx.font = `700 ${Math.max(10, Math.round(laneH * 0.26))}px system-ui, sans-serif`;
    ctx.fillText(String(lane + 1), poolX + poolW + gutter * 0.45, cy);
  }

  for (const cut of scene.cuts) {
    const x = poolX + 16 + cut.fraction * (poolW - 32);
    ctx.save();
    ctx.strokeStyle = "#fbbf24";
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(x, poolY + 2);
    ctx.lineTo(x, poolY + poolH - 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#fbbf24";
    ctx.font = `700 ${Math.max(10, Math.round(laneH * 0.24))}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(cut.label, x, poolY - 1);
    ctx.restore();
  }

  const laneUse = new Map<number, number>();
  for (const swimmer of scene.swimmers) {
    const used = laneUse.get(swimmer.laneIndex) ?? 0;
    laneUse.set(swimmer.laneIndex, used + 1);
    const slot = used;
    const cy = poolY + swimmer.laneIndex * laneH + laneH / 2 + (swimmer.ghost ? laneH * 0.18 : slot > 0 ? -laneH * 0.12 : 0);
    const x = poolX + 18 + swimmer.progress.fraction * (poolW - 36);
    const direction = travelDirection(swimmer.progress.lengthIndex);
    const phase = strokeCycle(swimmer.progress.elapsed, swimmer.progress.strokeNow);
    drawWake(ctx, x, cy, direction, swimmer.ghost ? "#f8fafc" : swimmer.color, phase);
    const wall = wallPhase(swimmer.progress, Math.max(1, Math.round(swimmer.progress.totalDistance / Math.max(scene.poolLength, 1))));
    drawSwimmerSprite(ctx, x, cy, swimmer, wall, Math.max(1, Math.min(1.7, laneH / 40)));

    const label = swimmer.ghost ? swimmer.name : swimmer.name;
    ctx.save();
    ctx.font = `700 ${Math.max(9, Math.round(laneH * 0.2))}px system-ui, sans-serif`;
    const width = Math.min(poolW * 0.28, ctx.measureText(label).width + 10);
    const labelX = direction === "right" ? x - width - 8 : x + 8;
    const labelY = cy - laneH * 0.28;
    ctx.fillStyle = swimmer.ghost ? "rgba(15,23,42,0.55)" : "rgba(15,23,42,0.78)";
    roundRect(ctx, labelX, labelY, width, Math.max(12, laneH * 0.26), 6);
    ctx.fill();
    ctx.fillStyle = "#f8fafc";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, labelX + width / 2, labelY + Math.max(12, laneH * 0.26) / 2, width - 6);
    ctx.restore();
  }

  ctx.restore();
}

export interface BroadcastFrame {
  width: number;
  height: number;
  eventName: string;
  course: Course;
  clock: string;
  standings: Standing[];
  scene: PoolScene;
  watermark: { enabled: boolean; text: string };
}

export function drawVerticalBroadcast(
  ctx: CanvasRenderingContext2D,
  frame: BroadcastFrame
) {
  const { width, height } = frame;
  ctx.clearRect(0, 0, width, height);
  const background = ctx.createLinearGradient(0, 0, 0, height);
  background.addColorStop(0, "#022c22");
  background.addColorStop(0.2, "#082f49");
  background.addColorStop(1, "#020617");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = "#6ee7b7";
  ctx.font = "700 14px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("GREEN MACHINES", 28, 28);
  ctx.fillStyle = "#f8fafc";
  ctx.font = "800 32px system-ui, sans-serif";
  ctx.fillText(frame.eventName, 28, 50, width - 180);
  ctx.fillStyle = "#022c22";
  roundRect(ctx, 28, 96, 72, 28, 14);
  ctx.fillStyle = "#6ee7b7";
  ctx.fill();
  ctx.fillStyle = "#022c22";
  ctx.font = "800 14px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(frame.course, 64, 110);

  ctx.textAlign = "right";
  ctx.fillStyle = "#f8fafc";
  ctx.font = "800 40px ui-monospace, monospace";
  ctx.textBaseline = "top";
  ctx.fillText(frame.clock, width - 28, 48);

  const poolTop = 150;
  const poolHeight = Math.round(height * 0.52);
  drawPool(
    ctx,
    { x: 16, y: poolTop, width: width - 32, height: poolHeight },
    frame.scene
  );

  const boardY = poolTop + poolHeight + 16;
  ctx.fillStyle = "rgba(15,23,42,0.72)";
  roundRect(ctx, 20, boardY, width - 40, height - boardY - 56, 16);
  ctx.fill();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = "700 13px system-ui, sans-serif";
  ctx.fillStyle = "#94a3b8";
  ctx.fillText("PLACE", 36, boardY + 22);
  ctx.fillText("GAP", width - 168, boardY + 22);
  ctx.fillText("SPLIT", width - 78, boardY + 22);

  const rows = frame.standings.slice(0, 8);
  rows.forEach((row, index) => {
    const y = boardY + 48 + index * 28;
    ctx.fillStyle = row.color;
    ctx.beginPath();
    ctx.arc(40, y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f8fafc";
    ctx.font = "800 16px system-ui, sans-serif";
    ctx.fillText(`${row.place}`, 56, y);
    ctx.font = "700 16px system-ui, sans-serif";
    ctx.fillText(`L${row.lane}  ${row.name}`, 84, y, width - 280);
    ctx.textAlign = "right";
    ctx.fillStyle = row.place === 1 ? "#6ee7b7" : "#f8fafc";
    ctx.fillText(row.finished ? formatTime(row.timeInSeconds) : formatGap(row.gapSeconds, row.place), width - 96, y);
    ctx.fillStyle = "#cbd5e1";
    ctx.fillText(row.splitLabel, width - 36, y);
    ctx.textAlign = "left";
  });

  if (frame.watermark.enabled && frame.watermark.text) {
    ctx.save();
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    const textWidth = Math.min(width - 80, frame.watermark.text.length * 11 + 28);
    roundRect(ctx, (width - textWidth) / 2, height - 42, textWidth, 26, 13);
    ctx.fill();
    ctx.globalAlpha = 0.78;
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "600 14px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(frame.watermark.text, width / 2, height - 29);
    ctx.restore();
  }
}
