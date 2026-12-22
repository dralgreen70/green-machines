import { formatTime } from "@/lib/utils";
import { poolLengthFor, strokeLabel } from "../events";
import { projectRace, raceEntries, type Projection } from "../project";
import { formatGap, timeAtDistance, type RankedSwimmer } from "../timing";
import type { RaceModel } from "../types";
import { blendBox, followCamera, type WorldBox } from "./camera";
import { hash01, poseFor } from "./pose";
import { drawRace3D, status3D } from "../render3d";
import { broadcastShot } from "../render3d/cameras";
import { crowdMood, finishFlash } from "./drama";
import { hallBoard } from "./hallBoard";
import { drawRaceScene, type SceneInput } from "./scene";
import { roundRect } from "./shapes";
import { buildTimeline, type Timeline } from "./timeline";
import { View } from "./view";

/** Everything is laid out on a 1080×1920 design canvas and scaled to fit. */
export const DESIGN_W = 1080;
export const DESIGN_H = 1920;

const MEDALS = ["#facc15", "#e2e8f0", "#f59e0b"];
export const FONT = "system-ui, -apple-system, 'Segoe UI', sans-serif";
export const MONO = "ui-monospace, 'SF Mono', Menlo, monospace";

export interface Broadcast {
  model: RaceModel;
  entries: RankedSwimmer[];
  timeline: Timeline;
  duration: number;
  poolLength: number;
  /** Race seconds at which each wall is first reached, with the leader then. */
  walls: Array<{ distance: number; time: number; laneIndex: number; name: string }>;
  /** Race seconds of every real finish, fastest first. */
  finishes: Array<{ laneIndex: number; time: number; name: string; color: string }>;
  /** One swimmer (usually racing a ghost of themself): no places or medals. */
  solo: boolean;
}

export interface BroadcastOptions {
  /** Shorter intro, results hold, and race length, for highlight reels. */
  intro?: number;
  outro?: number;
  maxRaceSeconds?: number;
  /** Keep near real speed: show the start, then cut to the finish. */
  highlight?: boolean;
}

export function prepareBroadcast(model: RaceModel, speed: number, options: BroadcastOptions = {}): Broadcast {
  const entries = raceEntries(model);
  const projection = projectRace(model, 0);
  const poolLength = poolLengthFor(model.course);
  const finishes = entries
    .map((e) => ({ laneIndex: e.laneIndex, time: e.clock.timeInSeconds, name: e.name, color: e.color }))
    .sort((a, b) => a.time - b.time);
  const maxLengths = Math.max(1, ...entries.map((e) => e.clock.lengths));
  const walls: Broadcast["walls"] = [];
  for (let length = 1; length <= maxLengths; length += 1) {
    const distance = length * poolLength;
    let best: { time: number; entry: RankedSwimmer } | null = null;
    for (const entry of entries) {
      if (entry.clock.lengths < length) continue;
      const time = timeAtDistance(entry.clock, distance);
      if (!best || time < best.time) best = { time, entry };
    }
    if (!best) break;
    walls.push({
      distance,
      time: best.time,
      laneIndex: best.entry.laneIndex,
      name: best.entry.name,
    });
  }
  const duration = projection.duration;
  return {
    model,
    entries,
    timeline: buildTimeline(duration, finishes[0]?.time ?? null, speed, {
      intro: options.intro,
      outro: options.outro,
      maxRaceSeconds: options.maxRaceSeconds,
      highlight: options.highlight ? { walls: walls.map((w) => w.time) } : undefined,
    }),
    solo: entries.length === 1,
    duration,
    poolLength,
    walls,
    finishes,
  };
}

export function setSpacing(ctx: CanvasRenderingContext2D, px: number): void {
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ("letterSpacing" in c) c.letterSpacing = `${px}px`;
}

export function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function easeOut(t: number): number {
  const k = clamp01(t);
  return 1 - Math.pow(1 - k, 3);
}

function cameraFor(b: Broadcast, raceTime: number, videoTime: number, rect: { width: number; height: number }): WorldBox {
  const lanes = [
    ...b.entries.map((e) => e.laneIndex),
    ...b.model.ghosts.filter((g) => g.mode !== "cut" && g.laneIndex != null).map((g) => g.laneIndex as number),
  ];
  // Keep the walls clear of the header (top) and the scoreboard (bottom).
  const safe = { before: 0.2, after: 0.25 };
  const base = { poolLength: b.poolLength, lanes, viewWidth: rect.width, viewHeight: rect.height, samples: [], safe };
  const start = followCamera({ ...base, framing: "start" });
  if (videoTime < b.timeline.intro) return start;
  const samples = [0, 0.3, 0.6, 0.9].map((back) => {
    const t = Math.max(0, raceTime - back);
    const p = projectRace(b.model, t);
    const xs = p.swimmers.filter((s) => !s.ghost).map((s) => poseFor(s.progress, b.poolLength).worldX);
    const leader = p.standings[0];
    return { xs, leaderX: leader ? poseFor(leader.progress, b.poolLength).worldX : null };
  });
  const follow = followCamera({ ...base, samples, framing: "follow" });
  const intoRace = (videoTime - b.timeline.intro) / 1.4;
  if (intoRace < 1) return blendBox(start, follow, intoRace);
  // For the results card, lift the finish wall into the open top of the frame.
  const afterRace = videoTime - b.timeline.raceEndsAt - 0.3;
  if (afterRace > 0) {
    const lengths = Math.max(1, ...b.entries.map((e) => e.clock.lengths));
    const wallX = lengths % 2 === 1 ? b.poolLength : 0;
    const visible = follow.x1 - follow.x0;
    const x0 = wallX === 0 ? -0.45 * visible : wallX - 0.7 * visible;
    const results = { ...follow, x0, x1: x0 + visible };
    return blendBox(follow, results, afterRace / 1.2);
  }
  return follow;
}

export interface FrameOptions {
  /** Canvas pixel size; the 1080×1920 layout is scaled to it. */
  width: number;
  height: number;
  videoTime: number;
  /** On-screen playback, which may trade resolution for smoothness. */
  live?: boolean;
  /** Draw the original 2D pool, by choice or because 3D can't run. */
  flat?: boolean;
}

function soloWin(b: Broadcast): boolean {
  return resultRows(b).some((row) => row.badge?.good);
}

export function drawBroadcastFrame(ctx: CanvasRenderingContext2D, b: Broadcast, opts: FrameOptions): void {
  const { timeline } = b;
  const v = opts.videoTime;
  const raceTime = timeline.raceTimeAt(v);
  const projection = projectRace(b.model, raceTime);
  const rect = { x: 0, y: 0, width: DESIGN_W, height: DESIGN_H };

  ctx.save();
  ctx.scale(opts.width / DESIGN_W, opts.height / DESIGN_H);
  ctx.fillStyle = "#020617";
  ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);

  const inIntro = v < timeline.intro;
  // The race clock stands still in the lineup and the results; the hall doesn't.
  const hallTime = raceTime + Math.min(0, v - timeline.intro) + Math.max(0, v - timeline.raceEndsAt);
  const finishedPlaces = new Map(
    projection.standings.filter((row) => row.finished).map((row) => [row.laneIndex, row.place])
  );
  const scene: SceneInput = {
    swimmers: projection.swimmers,
    cuts: projection.cuts,
    poolLength: b.poolLength,
    course: b.model.course,
    waterTime: v,
    crowd: crowdMood(b.model, hallTime),
    board: hallBoard(b.model, projection, raceTime),
    flash: finishFlash(b.model, hallTime),
    places: b.solo ? new Map() : finishedPlaces,
  };
  const shot = broadcastShot(b, raceTime, v);
  const marks = clamp01((v - (timeline.intro - 1.15)) / 0.7);
  const drawn = !opts.flat && drawRace3D(
    ctx,
    rect,
    {
      ...scene,
      ready: inIntro ? marks : 1,
      cuts: inIntro ? [] : scene.cuts,
      labels: inIntro || v > timeline.raceEndsAt + 1.5 ? "none" : "chips",
      // Alone in the pool, beating your old best is the win.
      places: b.solo && soloWin(b) ? new Map(b.finishes.map((f) => [f.laneIndex, 1])) : scene.places,
      medals: !b.solo,
    },
    shot,
    opts.live
  );
  // While 3D loads, hold on dark water; only draw flat if 3D can't run here.
  if (!drawn && (opts.flat || status3D() !== "loading")) {
    const view = new View(rect, cameraFor(b, raceTime, v, rect), "vertical");
    drawRaceScene(ctx, view, { ...scene, swimmers: inIntro ? [] : scene.swimmers });
  }

  // Slow-motion vignette.
  const slow = timeline.slow && raceTime > timeline.slow.from && raceTime < timeline.slow.to && v < timeline.raceEndsAt;
  if (slow) {
    const g = ctx.createRadialGradient(DESIGN_W / 2, DESIGN_H / 2, DESIGN_H * 0.3, DESIGN_W / 2, DESIGN_H / 2, DESIGN_H * 0.75);
    g.addColorStop(0, "rgba(2,6,23,0)");
    g.addColorStop(1, "rgba(2,6,23,0.45)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
  }

  drawHeader(ctx, b, raceTime, v, slow === true);
  if (inIntro) drawIntro(ctx, b, v);
  else if (v < timeline.raceEndsAt + 0.5) {
    drawSplitToast(ctx, b, raceTime);
    drawBoard(ctx, projection, 1, b.solo);
  } else {
    drawBoard(ctx, projection, 1 - easeOut((v - timeline.raceEndsAt - 0.5) / 0.4), b.solo);
    drawResults(ctx, b, v - timeline.raceEndsAt - 0.5);
    drawConfetti(ctx, b, v - timeline.raceEndsAt - 0.5);
  }

  if (timeline.cut) drawCutMarker(ctx, b, v - timeline.cut.video);

  // Start flash.
  const sinceStart = v - timeline.intro;
  if (sinceStart >= 0 && sinceStart < 0.3) {
    ctx.fillStyle = `rgba(255,255,255,${0.55 * (1 - sinceStart / 0.3)})`;
    ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
  }

  if (b.model.watermark.enabled && b.model.watermark.text.trim()) {
    drawWatermark(ctx, b.model.watermark.text.trim());
  }
  ctx.restore();
}

/** What's left after the cut, e.g. "FINAL 50". */
export function cutLabel(b: Broadcast): string {
  const cut = b.timeline.cut;
  if (!cut) return "";
  const wall = b.walls.find((w) => Math.abs(w.time - (cut.to + 0.4)) < 0.01);
  const total = Math.max(1, ...b.entries.map((e) => e.clock.lengths)) * b.poolLength;
  return wall ? `FINAL ${total - wall.distance}${unit(b)}` : "THE FINISH";
}

function drawCutMarker(ctx: CanvasRenderingContext2D, b: Broadcast, since: number): void {
  // Dip to black across the jump.
  const dip = 1 - clamp01(Math.abs(since) / 0.28);
  if (dip > 0) {
    ctx.fillStyle = `rgba(2,6,23,${dip * 0.95})`;
    ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
  }
  if (since < 0 || since > 2.2) return;
  const a = easeOut(since / 0.3) * (1 - clamp01((since - 1.8) / 0.4));
  const label = cutLabel(b);
  ctx.save();
  ctx.globalAlpha = a;
  ctx.font = `900 44px ${FONT}`;
  setSpacing(ctx, 6);
  const w = ctx.measureText(label).width + 80;
  const x = DESIGN_W / 2 - w / 2;
  const y = 330 + (1 - a) * 20;
  ctx.fillStyle = "rgba(16,185,129,0.95)";
  roundRect(ctx, x, y, w, 82, 41);
  ctx.fill();
  ctx.fillStyle = "#022c22";
  ctx.textAlign = "center";
  ctx.fillText(label, DESIGN_W / 2 + 3, y + 57);
  setSpacing(ctx, 0);
  ctx.restore();
}

function meetLine(b: Broadcast): string {
  const lane = b.model.lanes.find((l) => l.timeInSeconds && l.meetName);
  const stroke = b.entries[0] ? strokeLabel(b.entries[0].stroke) : "";
  return [lane?.meetName, lane?.date?.slice(0, 4)].filter(Boolean).join(" · ") || stroke;
}

function drawHeader(ctx: CanvasRenderingContext2D, b: Broadcast, raceTime: number, v: number, slow: boolean): void {
  const g = ctx.createLinearGradient(0, 0, 0, 430);
  g.addColorStop(0, "rgba(2,6,23,0.92)");
  g.addColorStop(0.6, "rgba(2,6,23,0.55)");
  g.addColorStop(1, "rgba(2,6,23,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, DESIGN_W, 430);

  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const brand = b.model.watermark.enabled && b.model.watermark.text.trim() ? b.model.watermark.text.trim().toUpperCase() : "RACE STUDIO";
  ctx.fillStyle = "#6ee7b7";
  ctx.font = `800 28px ${FONT}`;
  setSpacing(ctx, 5);
  ctx.fillText(brand, 56, 104, 620);
  setSpacing(ctx, 0);

  ctx.fillStyle = "#f8fafc";
  ctx.font = `900 64px ${FONT}`;
  ctx.fillText((b.model.heatName || "Swim").toUpperCase(), 56, 178, 640);

  ctx.font = `800 26px ${FONT}`;
  const pill = b.model.course;
  const pw = ctx.measureText(pill).width + 34;
  ctx.fillStyle = "#6ee7b7";
  roundRect(ctx, 56, 204, pw, 44, 22);
  ctx.fill();
  ctx.fillStyle = "#022c22";
  ctx.textAlign = "center";
  ctx.fillText(pill, 56 + pw / 2, 236);
  ctx.textAlign = "left";
  ctx.fillStyle = "#cbd5e1";
  ctx.font = `600 28px ${FONT}`;
  ctx.fillText(meetLine(b), 56 + pw + 18, 236, 600 - pw);

  if (slow) {
    const pulse = 0.55 + 0.45 * Math.sin(v * 8);
    ctx.fillStyle = "rgba(239,68,68,0.92)";
    roundRect(ctx, 56, 270, 250, 46, 23);
    ctx.fill();
    ctx.fillStyle = `rgba(255,255,255,${pulse})`;
    ctx.beginPath();
    ctx.arc(82, 293, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.font = `900 24px ${FONT}`;
    setSpacing(ctx, 3);
    ctx.fillText("SLOW MOTION", 102, 302);
    setSpacing(ctx, 0);
  }

  // Race clock.
  ctx.fillStyle = "rgba(2,6,23,0.85)";
  roundRect(ctx, 724, 64, 300, 118, 26);
  ctx.fill();
  ctx.strokeStyle = "rgba(110,231,183,0.55)";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = "#f8fafc";
  ctx.font = `800 72px ${MONO}`;
  ctx.textAlign = "center";
  // Solo races stop the clock at the swimmer's touch, like a scoreboard.
  const stopAt = b.solo && b.finishes[0] ? b.finishes[0].time : b.duration;
  ctx.fillText(formatTime(Math.min(raceTime, stopAt)), 874, 150, 272);
  ctx.textAlign = "left";
}

function drawIntro(ctx: CanvasRenderingContext2D, b: Broadcast, v: number): void {
  const intro = b.timeline.intro;
  const appear = easeOut(v / 0.6);
  const leave = clamp01((v - (intro - 1.25)) / 0.35);
  const alpha = appear * (1 - leave);
  const ghostRows = b.model.ghosts
    .filter((g) => g.mode === "past-self" || g.mode === "target" || g.mode === "swimmer")
    .map((g) => ({ lane: (g.laneIndex ?? 0) + 1, name: g.label, color: "#e2e8f0", ghost: true, time: g.timeInSeconds }));
  const rows = [
    ...b.entries.map((e) => ({ lane: e.lane, name: e.name, color: e.color, ghost: false, time: 0 })),
    ...ghostRows,
  ].slice(0, 8);
  if (alpha > 0.01 && rows.length) {
    ctx.save();
    ctx.globalAlpha = alpha;
    const rowH = 88;
    const h = 150 + rows.length * rowH;
    const y = DESIGN_H / 2 - h / 2 + (1 - appear) * 80;
    ctx.fillStyle = "rgba(2,6,23,0.86)";
    roundRect(ctx, 70, y, DESIGN_W - 140, h, 40);
    ctx.fill();
    ctx.fillStyle = "#6ee7b7";
    ctx.font = `900 30px ${FONT}`;
    setSpacing(ctx, 6);
    ctx.textAlign = "left";
    ctx.fillText("ON THE BLOCKS", 120, y + 92);
    setSpacing(ctx, 0);
    rows.forEach((row, i) => {
      const ry = y + 130 + i * rowH;
      const slide = easeOut((v - 0.15 - i * 0.12) / 0.4);
      ctx.save();
      ctx.globalAlpha = alpha * slide;
      ctx.translate((1 - slide) * 60, 0);
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      roundRect(ctx, 110, ry, DESIGN_W - 220, rowH - 14, 22);
      ctx.fill();
      ctx.fillStyle = row.color;
      roundRect(ctx, 110, ry, 14, rowH - 14, 7);
      ctx.fill();
      ctx.fillStyle = "#94a3b8";
      ctx.font = `800 30px ${FONT}`;
      ctx.fillText(row.ghost ? "GHOST" : `LANE ${row.lane}`, 150, ry + 48);
      ctx.fillStyle = row.ghost ? "#cbd5e1" : "#f8fafc";
      ctx.font = row.ghost ? `800 34px ${FONT}` : `900 40px ${FONT}`;
      ctx.fillText(row.ghost ? row.name : row.name.toUpperCase(), 330, ry + 50, row.ghost ? 400 : 600);
      if (row.ghost) {
        ctx.textAlign = "right";
        ctx.font = `800 34px ${MONO}`;
        ctx.fillText(formatTime(row.time), DESIGN_W - 150, ry + 50);
        ctx.textAlign = "left";
      }
      ctx.restore();
    });
    ctx.restore();
  }
  // Take your marks.
  const marks = clamp01((v - (intro - 1.05)) / 0.25);
  if (marks > 0) {
    ctx.save();
    ctx.globalAlpha = marks;
    ctx.fillStyle = "rgba(2,6,23,0.55)";
    roundRect(ctx, 120, DESIGN_H / 2 - 90, DESIGN_W - 240, 180, 40);
    ctx.fill();
    ctx.fillStyle = "#f8fafc";
    ctx.textAlign = "center";
    ctx.font = `900 78px ${FONT}`;
    setSpacing(ctx, 4);
    ctx.fillText("TAKE YOUR MARKS", DESIGN_W / 2, DESIGN_H / 2 + 28, DESIGN_W - 300);
    setSpacing(ctx, 0);
    ctx.restore();
  }
}

function unit(b: Broadcast): string {
  return b.model.course === "SCY" ? "Y" : "M";
}

function drawSplitToast(ctx: CanvasRenderingContext2D, b: Broadcast, raceTime: number): void {
  const wall = [...b.walls].reverse().find((w) => raceTime >= w.time && raceTime - w.time < 2.4);
  if (!wall) return;
  const age = raceTime - wall.time;
  const show = easeOut(age / 0.3) * (1 - clamp01((age - 2.0) / 0.4));
  const final = wall === b.walls[b.walls.length - 1];
  ctx.save();
  ctx.globalAlpha = show;
  const y = 340 - (1 - show) * 30;
  const text = final ? (b.solo ? "FINISH" : "WINNER") : `${wall.distance}${unit(b)} SPLIT`;
  ctx.fillStyle = final ? "rgba(250,204,21,0.95)" : "rgba(16,185,129,0.95)";
  roundRect(ctx, 56, y, 968, 96, 30);
  ctx.fill();
  ctx.fillStyle = "#022c22";
  ctx.font = `900 30px ${FONT}`;
  setSpacing(ctx, 3);
  ctx.textAlign = "left";
  ctx.fillText(text, 90, y + 60);
  setSpacing(ctx, 0);
  ctx.font = `900 40px ${FONT}`;
  ctx.fillText(wall.name.toUpperCase(), 330, y + 62, 420);
  ctx.textAlign = "right";
  ctx.font = `800 44px ${MONO}`;
  ctx.fillText(formatTime(wall.time), 990, y + 64);
  ctx.restore();
}

function drawBoard(ctx: CanvasRenderingContext2D, projection: Projection, alpha = 1, solo = false): void {
  if (alpha <= 0.01) return;
  const rows = projection.standings.slice(0, 6);
  if (!rows.length) return;
  const rowH = 72;
  const deltas = projection.deltas.filter((d) => d.mode === "past-self" || d.mode === "target").slice(0, 2);
  const h = 40 + rows.length * rowH + (deltas.length ? 70 : 0);
  const y = DESIGN_H - 120 - h;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = "rgba(2,6,23,0.8)";
  roundRect(ctx, 40, y, DESIGN_W - 80, h, 36);
  ctx.fill();
  rows.forEach((row, i) => {
    const ry = y + 24 + i * rowH;
    const cy = ry + rowH / 2;
    const medal = row.finished && !solo ? MEDALS[row.place - 1] : undefined;
    ctx.fillStyle = solo ? row.color : (medal ?? "rgba(255,255,255,0.1)");
    ctx.beginPath();
    ctx.arc(96, cy, solo ? 14 : 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.textBaseline = "middle";
    if (!solo) {
      ctx.fillStyle = medal ? "#0f172a" : "#f8fafc";
      ctx.font = `900 30px ${FONT}`;
      ctx.textAlign = "center";
      ctx.fillText(String(row.place), 96, cy + 1);
    }
    ctx.fillStyle = row.color;
    roundRect(ctx, 140, cy - 22, 10, 44, 5);
    ctx.fill();
    ctx.textAlign = "left";
    ctx.fillStyle = "#94a3b8";
    ctx.font = `800 26px ${FONT}`;
    ctx.fillText(`L${row.lane}`, 168, cy + 1);
    ctx.fillStyle = "#f8fafc";
    ctx.font = `800 36px ${FONT}`;
    ctx.fillText(row.name.toUpperCase(), 228, cy + 1, 430);
    ctx.textAlign = "right";
    ctx.font = `800 36px ${MONO}`;
    ctx.fillStyle = row.finished ? (row.place === 1 ? "#facc15" : "#f8fafc") : row.place === 1 ? "#6ee7b7" : "#e2e8f0";
    const live = solo ? "" : formatGap(row.gapSeconds, row.place);
    ctx.fillText(row.finished ? formatTime(row.timeInSeconds) : live, 1000, cy + 1);
  });
  if (deltas.length) {
    const dy = y + 24 + rows.length * rowH + 8;
    let dx = 80;
    ctx.textAlign = "left";
    ctx.font = `800 26px ${FONT}`;
    for (const d of deltas) {
      const ahead = d.aheadBySeconds >= 0;
      const text = `${ahead ? "▲" : "▼"} ${Math.abs(d.aheadBySeconds).toFixed(2)} vs ${d.label}`;
      const w = ctx.measureText(text).width + 40;
      ctx.fillStyle = ahead ? "rgba(16,185,129,0.22)" : "rgba(239,68,68,0.22)";
      roundRect(ctx, dx, dy, w, 50, 25);
      ctx.fill();
      ctx.fillStyle = ahead ? "#6ee7b7" : "#fca5a5";
      ctx.fillText(text, dx + 20, dy + 26, w - 30);
      dx += w + 16;
    }
  }
  ctx.textBaseline = "alphabetic";
  ctx.restore();
}

interface ResultRow {
  place: number;
  name: string;
  color: string;
  time: number;
  badge: { text: string; good: boolean } | null;
}

export function resultRows(b: Broadcast): ResultRow[] {
  return b.finishes.map((f, i) => {
    const past = b.model.ghosts.find((g) => g.mode === "past-self" && g.laneIndex === f.laneIndex);
    const target = b.model.ghosts.find((g) => g.mode === "target" && g.laneIndex === f.laneIndex);
    const cut = b.model.ghosts.find((g) => g.mode === "cut");
    let badge: ResultRow["badge"] = null;
    if (past) {
      const drop = past.timeInSeconds - f.time;
      badge = drop > 0.005
        ? { text: `NEW BEST −${drop.toFixed(2)}`, good: true }
        : { text: `+${Math.abs(drop).toFixed(2)} vs best`, good: false };
    } else if (target) {
      const under = target.timeInSeconds - f.time;
      badge = under >= 0 ? { text: "HIT TARGET", good: true } : { text: `${Math.abs(under).toFixed(2)} off target`, good: false };
    } else if (cut) {
      const under = cut.timeInSeconds - f.time;
      badge = under >= 0 ? { text: `MADE ${cut.label.toUpperCase()}`, good: true } : { text: `${Math.abs(under).toFixed(2)} to ${cut.label}`, good: false };
    }
    return { place: i + 1, name: f.name, color: f.color, time: f.time, badge };
  });
}

function drawResults(ctx: CanvasRenderingContext2D, b: Broadcast, age: number): void {
  if (age < 0) return;
  const rows = resultRows(b).slice(0, 6);
  const show = easeOut(age / 0.5);
  const rowH = 118;
  const h = 170 + rows.length * rowH;
  const y = DESIGN_H - 120 - h + (1 - show) * 200;
  ctx.save();
  ctx.globalAlpha = show;
  ctx.fillStyle = "rgba(2,6,23,0.9)";
  roundRect(ctx, 40, y, DESIGN_W - 80, h, 40);
  ctx.fill();
  ctx.strokeStyle = "rgba(250,204,21,0.5)";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = "#facc15";
  ctx.font = `900 34px ${FONT}`;
  setSpacing(ctx, 8);
  ctx.textAlign = "left";
  ctx.fillText(b.solo ? "FINAL TIME" : "FINAL RESULTS", 90, y + 90);
  setSpacing(ctx, 0);
  rows.forEach((row, i) => {
    const ry = y + 130 + i * rowH;
    const pop = easeOut((age - 0.25 - i * 0.18) / 0.35);
    ctx.save();
    ctx.globalAlpha = show * pop;
    ctx.translate((1 - pop) * 80, 0);
    const medal = b.solo ? undefined : MEDALS[row.place - 1];
    ctx.fillStyle = b.solo ? row.color : (medal ?? "rgba(255,255,255,0.12)");
    ctx.beginPath();
    ctx.arc(112, ry + 46, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = medal ? "#0f172a" : "#f8fafc";
    ctx.font = `900 40px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(b.solo ? (row.badge?.good ? "★" : "✓") : String(row.place), 112, ry + 48);
    ctx.textAlign = "left";
    ctx.fillStyle = row.color;
    roundRect(ctx, 170, ry + 14, 10, 64, 5);
    ctx.fill();
    ctx.fillStyle = "#f8fafc";
    ctx.font = `900 42px ${FONT}`;
    ctx.fillText(row.name.toUpperCase(), 200, row.badge ? ry + 30 : ry + 48, 470);
    if (row.badge) {
      ctx.font = `900 26px ${FONT}`;
      const w = ctx.measureText(row.badge.text).width + 32;
      ctx.fillStyle = row.badge.good ? "#10b981" : "rgba(148,163,184,0.25)";
      roundRect(ctx, 200, ry + 54, w, 42, 21);
      ctx.fill();
      ctx.fillStyle = row.badge.good ? "#022c22" : "#cbd5e1";
      ctx.fillText(row.badge.text, 216, ry + 76);
    }
    ctx.textAlign = "right";
    ctx.fillStyle = row.place === 1 ? "#facc15" : "#f8fafc";
    ctx.font = `800 50px ${MONO}`;
    ctx.fillText(formatTime(row.time), 1000, ry + 48);
    ctx.restore();
  });
  ctx.textBaseline = "alphabetic";
  ctx.restore();
}

const CONFETTI = ["#facc15", "#22c55e", "#38bdf8", "#f472b6", "#f8fafc", "#fb923c"];

function drawConfetti(ctx: CanvasRenderingContext2D, b: Broadcast, age: number): void {
  if (age < 0.2 || age > 4) return;
  if (!resultRows(b).some((row) => row.badge?.good)) return;
  const t = age - 0.2;
  ctx.save();
  for (let i = 0; i < 90; i += 1) {
    const r1 = hash01(i, 1);
    const r2 = hash01(i, 2);
    const r3 = hash01(i, 3);
    const x = DESIGN_W * r1 + Math.sin(t * (2 + r2 * 3) + i) * 40;
    const y = -60 + t * (380 + r2 * 420) + 30 * t * t - r3 * 400;
    if (y < -40 || y > DESIGN_H) continue;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * (3 + r3 * 6) + i);
    ctx.globalAlpha = Math.min(1, (4 - age) / 0.8);
    ctx.fillStyle = CONFETTI[i % CONFETTI.length]!;
    ctx.fillRect(-9, -4, 18, 8);
    ctx.restore();
  }
  ctx.restore();
}

function drawWatermark(ctx: CanvasRenderingContext2D, text: string): void {
  ctx.save();
  ctx.font = `700 26px ${FONT}`;
  const w = Math.min(DESIGN_W - 160, ctx.measureText(text).width + 48);
  ctx.fillStyle = "rgba(2,6,23,0.5)";
  roundRect(ctx, (DESIGN_W - w) / 2, DESIGN_H - 86, w, 50, 25);
  ctx.fill();
  ctx.fillStyle = "rgba(226,232,240,0.9)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, DESIGN_W / 2, DESIGN_H - 60, w - 30);
  ctx.restore();
}
