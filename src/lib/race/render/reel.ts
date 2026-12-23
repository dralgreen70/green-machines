import { formatTime } from "@/lib/utils";
import { safeDisplayName } from "../privacy";
import type { RaceModel } from "../types";
import {
  eventInfo,
  meetDates,
  raceModelFor,
  type MeetRecap,
  type RecapSwim,
  type RecapSwimmer,
} from "@/lib/recap/recap";
import {
  DESIGN_H,
  DESIGN_W,
  FONT,
  MONO,
  clamp01,
  drawBroadcastFrame,
  easeOut,
  prepareBroadcast,
  setSpacing,
  type Broadcast,
} from "./broadcast";
import { hash01 } from "./pose";
import { roundRect } from "./shapes";

/**
 * A meet highlight reel: a title card, each chosen swim racing the swimmer's
 * previous best, then a summary card. Built from the same broadcast frames as
 * a single-race export, so everything is drawn on the 1080×1920 design canvas.
 */
export const TITLE_SECONDS = 2.8;
export const SUMMARY_SECONDS = 5;
/** Each side of the dip to black between parts. */
const FADE = 0.3;
/** Race portion of each swim in the reel, before the slow-motion finish. */
const REEL_RACE_SECONDS = 27;

export interface ReelSegment {
  swim: RecapSwim;
  broadcast: Broadcast;
  start: number;
  end: number;
}

export interface Reel {
  name: string;
  meetName: string;
  dates: string;
  /** Small heading on the title card, and on the summary. */
  kicker: string;
  whole: string;
  /** Under the summary's total, such as "3 new cuts". */
  extra: string;
  /** Whose swim each one is, when there's more than one swimmer. */
  who: Map<number, string>;
  watermark: RaceModel["watermark"];
  /** Every swim at the meet, for the summary card. */
  swims: RecapSwim[];
  bests: number;
  totalDrop: number;
  segments: ReelSegment[];
  summaryStart: number;
  total: number;
}

/** Times that can be raced: a known distance, at least one length. */
function raceable(swim: RecapSwim): boolean {
  return eventInfo(swim.time).distance != null && swim.time.timeInSeconds > 0;
}

/** How a reel differs from one swimmer's meet. */
export interface ReelText {
  kicker?: string;
  whole?: string;
  dates?: string;
  extra?: string;
}

export function prepareReel(
  swimmer: RecapSwimmer,
  meet: MeetRecap,
  chosen: RecapSwim[],
  watermark: RaceModel["watermark"] = { enabled: true, text: "LaneReel" },
  text: ReelText = {}
): Reel {
  return build([{ swimmer, swims: meet.swims, chosen }], meet, watermark, text);
}

/** Several swimmers at one meet, a race each. */
export function prepareTeamReel(
  meet: Pick<MeetRecap, "meetName" | "startDate" | "endDate">,
  team: Array<{ swimmer: RecapSwimmer; swims: RecapSwim[]; chosen: RecapSwim[] }>,
  watermark: RaceModel["watermark"] = { enabled: true, text: "LaneReel" }
): Reel {
  return build(team, meet, watermark, {});
}

function build(
  team: Array<{ swimmer: RecapSwimmer; swims: RecapSwim[]; chosen: RecapSwim[] }>,
  meet: Pick<MeetRecap, "meetName" | "startDate" | "endDate">,
  watermark: RaceModel["watermark"],
  text: ReelText
): Reel {
  let at = TITLE_SECONDS;
  const picks = team.flatMap(({ swimmer, chosen }) => chosen.filter(raceable).map((swim) => ({ swimmer, swim })));
  const segments: ReelSegment[] = picks.map(({ swimmer, swim }) => {
    const broadcast = prepareBroadcast(raceModelFor(swimmer, swim, watermark), 1, {
      intro: 2.1,
      outro: 3.1,
      maxRaceSeconds: REEL_RACE_SECONDS,
      highlight: true,
    });
    const segment = { swim, broadcast, start: at, end: at + broadcast.timeline.total };
    at = segment.end;
    return segment;
  });
  const names = team.map(({ swimmer }) => safeDisplayName(swimmer.firstName, swimmer.lastName));
  const swims = team.flatMap((t) => t.swims);
  const bests = swims.filter((s) => s.isBest);
  // Everyone gets a line before anyone gets a second one.
  const inTurn = team.length > 1 ? team.flatMap((t) => t.swims.map((swim, i) => ({ swim, i }))).sort((a, b) => a.i - b.i).map((x) => x.swim) : swims;
  return {
    name: names.length === 1 ? names[0]! : names.length === 2 ? names.join(" & ") : `${names.length} swimmers`,
    meetName: meet.meetName,
    dates: text.dates ?? meetDates(meet.startDate, meet.endDate),
    kicker: text.kicker ?? "MEET RECAP",
    whole: text.whole ?? "THE WHOLE MEET",
    extra: text.extra ?? "",
    who: new Map(team.length > 1 ? team.flatMap((t, i) => t.swims.map((s) => [s.time.id, names[i]!] as [number, string])) : []),
    watermark,
    swims: inTurn,
    bests: bests.length,
    totalDrop: Math.round(bests.reduce((sum, s) => sum + (s.drop ?? 0), 0) * 100) / 100,
    segments,
    summaryStart: at,
    total: at + SUMMARY_SECONDS,
  };
}

export function drawReelFrame(
  ctx: CanvasRenderingContext2D,
  reel: Reel,
  opts: { width: number; height: number; videoTime: number; live?: boolean; flat?: boolean }
): void {
  const t = Math.max(0, Math.min(reel.total, opts.videoTime));
  let edgeStart = 0;
  let edgeEnd = TITLE_SECONDS;
  if (t < TITLE_SECONDS) {
    drawCard(ctx, opts, (c) => drawTitle(c, reel, t));
  } else if (t < reel.summaryStart) {
    const seg = reel.segments.find((s) => t >= s.start && t < s.end) ?? reel.segments[reel.segments.length - 1]!;
    drawBroadcastFrame(ctx, seg.broadcast, { width: opts.width, height: opts.height, videoTime: t - seg.start, live: opts.live, flat: opts.flat });
    edgeStart = seg.start;
    edgeEnd = seg.end;
  } else {
    drawCard(ctx, opts, (c) => drawSummary(c, reel, t - reel.summaryStart));
    edgeStart = reel.summaryStart;
    edgeEnd = reel.total + 1;
  }
  // Dip to black at every cut (but not at the very start or end).
  const fromStart = edgeStart === 0 ? Infinity : t - edgeStart;
  const toEnd = edgeEnd > reel.total ? Infinity : edgeEnd - t;
  const dip = 1 - clamp01(Math.min(fromStart, toEnd) / FADE);
  if (dip > 0) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = `rgba(2,6,23,${dip})`;
    ctx.fillRect(0, 0, opts.width, opts.height);
    ctx.restore();
  }
}

function drawCard(
  ctx: CanvasRenderingContext2D,
  opts: { width: number; height: number },
  body: (ctx: CanvasRenderingContext2D) => void
): void {
  ctx.save();
  ctx.scale(opts.width / DESIGN_W, opts.height / DESIGN_H);
  const bg = ctx.createLinearGradient(0, 0, 0, DESIGN_H);
  bg.addColorStop(0, "#03251c");
  bg.addColorStop(0.45, "#020617");
  bg.addColorStop(1, "#04162a");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
  // Lane lines, as if looking down at the pool.
  for (let i = 1; i < 8; i += 1) {
    const x = (DESIGN_W / 8) * i;
    ctx.fillStyle = "rgba(110,231,183,0.05)";
    ctx.fillRect(x - 3, 0, 6, DESIGN_H);
  }
  body(ctx);
  ctx.restore();
}

function brandText(reel: Reel): string {
  const text = reel.watermark.enabled ? reel.watermark.text.trim() : "";
  return (text || "Race Studio").toUpperCase();
}

function drawTitle(ctx: CanvasRenderingContext2D, reel: Reel, t: number): void {
  const a = easeOut(t / 0.6);
  ctx.translate(0, 150);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.globalAlpha = a;
  ctx.fillStyle = "#6ee7b7";
  ctx.font = `800 30px ${FONT}`;
  setSpacing(ctx, 8);
  ctx.fillText(brandText(reel), DESIGN_W / 2, 430, 900);
  ctx.fillText(reel.kicker, DESIGN_W / 2, 480, 900);
  setSpacing(ctx, 0);

  const nameIn = easeOut((t - 0.2) / 0.5);
  ctx.globalAlpha = nameIn;
  ctx.fillStyle = "#f8fafc";
  ctx.font = `900 132px ${FONT}`;
  ctx.fillText(reel.name.toUpperCase(), DESIGN_W / 2, 690 + (1 - nameIn) * 50, 960);

  const meetIn = easeOut((t - 0.45) / 0.5);
  ctx.globalAlpha = meetIn;
  ctx.fillStyle = "#e2e8f0";
  ctx.font = `800 50px ${FONT}`;
  wrapCentered(ctx, reel.meetName, DESIGN_W / 2, 800, 900, 62, 2);
  ctx.fillStyle = "#94a3b8";
  ctx.font = `600 38px ${FONT}`;
  ctx.fillText(reel.dates, DESIGN_W / 2, 950, 900);

  const tiles = [
    { value: String(reel.swims.length), label: reel.swims.length === 1 ? "SWIM" : "SWIMS" },
    { value: String(reel.bests), label: reel.bests === 1 ? "NEW BEST" : "NEW BESTS" },
    { value: reel.totalDrop > 0 ? `-${reel.totalDrop.toFixed(2)}` : "—", label: "SECONDS DROPPED" },
  ];
  const w = 290;
  const gap = 25;
  const x0 = DESIGN_W / 2 - (w * 3 + gap * 2) / 2;
  tiles.forEach((tile, i) => {
    const k = easeOut((t - 0.8 - i * 0.15) / 0.45);
    ctx.globalAlpha = k;
    const x = x0 + i * (w + gap);
    const y = 1080 + (1 - k) * 60;
    ctx.fillStyle = i === 1 && reel.bests > 0 ? "rgba(16,185,129,0.22)" : "rgba(255,255,255,0.07)";
    roundRect(ctx, x, y, w, 220, 36);
    ctx.fill();
    ctx.fillStyle = i === 1 && reel.bests > 0 ? "#6ee7b7" : "#f8fafc";
    ctx.font = `900 92px ${i === 2 ? MONO : FONT}`;
    ctx.fillText(tile.value, x + w / 2, y + 120, w - 30);
    ctx.fillStyle = "#94a3b8";
    ctx.font = `800 24px ${FONT}`;
    setSpacing(ctx, 3);
    ctx.fillText(tile.label, x + w / 2, y + 180, w - 30);
    setSpacing(ctx, 0);
  });
  ctx.globalAlpha = 1;
}

function wrapCentered(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number
): void {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  const shown = lines.slice(0, maxLines);
  if (lines.length > maxLines) shown[maxLines - 1] = `${shown[maxLines - 1]}…`;
  shown.forEach((l, i) => ctx.fillText(l, x, y + i * lineHeight, maxWidth));
}

export function swimBadge(swim: RecapSwim): { text: string; tone: "best" | "first" | "plain" } {
  if (swim.isBest && swim.drop != null) return { text: `-${swim.drop.toFixed(2)}`, tone: "best" };
  if (swim.firstSwim) return { text: "FIRST SWIM", tone: "first" };
  if (swim.drop != null) return { text: `+${Math.abs(swim.drop).toFixed(2)}`, tone: "plain" };
  return { text: "", tone: "plain" };
}

function drawSummary(ctx: CanvasRenderingContext2D, reel: Reel, t: number): void {
  const a = easeOut(t / 0.5);
  ctx.globalAlpha = a;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#6ee7b7";
  ctx.font = `800 30px ${FONT}`;
  setSpacing(ctx, 8);
  ctx.fillText(reel.whole, DESIGN_W / 2, 250);
  setSpacing(ctx, 0);
  ctx.fillStyle = "#f8fafc";
  ctx.font = `900 84px ${FONT}`;
  ctx.fillText(reel.name.toUpperCase(), DESIGN_W / 2, 350, 960);
  ctx.fillStyle = "#94a3b8";
  ctx.font = `600 34px ${FONT}`;
  ctx.fillText(reel.meetName, DESIGN_W / 2, 410, 940);

  const rows = reel.swims.slice(0, 10);
  const rowH = rows.length > 8 ? 102 : 116;
  const top = 480;
  rows.forEach((swim, i) => {
    const k = easeOut((t - 0.25 - i * 0.09) / 0.4);
    ctx.globalAlpha = k;
    const y = top + i * rowH;
    const x = 80 + (1 - k) * 60;
    const badge = swimBadge(swim);
    ctx.fillStyle = badge.tone === "best" ? "rgba(16,185,129,0.16)" : "rgba(255,255,255,0.06)";
    roundRect(ctx, x, y, DESIGN_W - 160, rowH - 16, 26);
    ctx.fill();
    ctx.textAlign = "left";
    ctx.fillStyle = "#f8fafc";
    ctx.font = `800 34px ${FONT}`;
    const who = reel.who.get(swim.time.id);
    ctx.fillText(`${who ? `${who}: ` : ""}${eventInfo(swim.time).title}`, x + 32, y + rowH / 2 + 4, who ? 430 : 380);
    ctx.textAlign = "right";
    ctx.font = `800 40px ${MONO}`;
    ctx.fillText(formatTime(swim.time.timeInSeconds), x + 650, y + rowH / 2 + 6);
    if (badge.text) {
      ctx.font = `900 26px ${badge.tone === "best" ? MONO : FONT}`;
      const bw = Math.max(110, Math.min(210, ctx.measureText(badge.text).width + 30));
      const bx = x + DESIGN_W - 160 - 30 - bw;
      ctx.fillStyle = badge.tone === "best" ? "#10b981" : badge.tone === "first" ? "rgba(56,189,248,0.25)" : "rgba(148,163,184,0.22)";
      roundRect(ctx, bx, y + rowH / 2 - 30, bw, 52, 26);
      ctx.fill();
      ctx.fillStyle = badge.tone === "best" ? "#022c22" : badge.tone === "first" ? "#bae6fd" : "#cbd5e1";
      ctx.textAlign = "center";
      ctx.fillText(badge.text, bx + bw / 2, y + rowH / 2 + 5, bw - 16);
    }
  });
  if (reel.swims.length > rows.length) {
    ctx.globalAlpha = a;
    ctx.textAlign = "center";
    ctx.fillStyle = "#94a3b8";
    ctx.font = `700 30px ${FONT}`;
    ctx.fillText(`+${reel.swims.length - rows.length} more`, DESIGN_W / 2, top + rows.length * rowH + 30);
  }

  // Totals banner.
  const k = easeOut((t - 0.4 - rows.length * 0.09) / 0.5);
  if (k > 0) {
    ctx.globalAlpha = k;
    const y = DESIGN_H - 300 + (1 - k) * 40;
    ctx.fillStyle = reel.bests > 0 ? "#10b981" : "rgba(255,255,255,0.1)";
    roundRect(ctx, 80, y, DESIGN_W - 160, 150, 40);
    ctx.fill();
    ctx.textAlign = "center";
    ctx.fillStyle = reel.bests > 0 ? "#022c22" : "#f8fafc";
    ctx.font = `900 52px ${FONT}`;
    const line =
      reel.bests > 0
        ? `${reel.bests} NEW BEST${reel.bests === 1 ? "" : "S"} · -${reel.totalDrop.toFixed(2)}s`
        : `${reel.swims.length} SWIM${reel.swims.length === 1 ? "" : "S"} IN THE BOOKS`;
    ctx.fillText(line, DESIGN_W / 2, y + (reel.extra ? 72 : 95), DESIGN_W - 220);
    if (reel.extra) {
      ctx.font = `800 36px ${FONT}`;
      ctx.fillText(reel.extra, DESIGN_W / 2, y + 120, DESIGN_W - 220);
    }
  }

  if (reel.bests > 0) drawSparkles(ctx, t);
  ctx.globalAlpha = 1;
}

function drawSparkles(ctx: CanvasRenderingContext2D, t: number): void {
  const colors = ["#6ee7b7", "#facc15", "#38bdf8", "#f472b6", "#f8fafc"];
  for (let i = 0; i < 40; i += 1) {
    const life = t - 0.6 - hash01(i, 3) * 1.2;
    if (life < 0) continue;
    const x = hash01(i, 1) * DESIGN_W + Math.sin(life * 2 + i) * 30;
    const y = -40 + life * (260 + hash01(i, 2) * 220);
    if (y > DESIGN_H + 40) continue;
    ctx.save();
    ctx.globalAlpha = 0.75;
    ctx.translate(x, y);
    ctx.rotate(life * (2 + hash01(i, 4) * 4));
    ctx.fillStyle = colors[i % colors.length]!;
    ctx.fillRect(-9, -5, 18, 10);
    ctx.restore();
  }
}

/** A short bright chime, used on the title and summary cards. */
function chime(ctx: OfflineAudioContext, at: number, level: number, notes: number[]): void {
  notes.forEach((freq, i) => {
    const start = at + i * 0.1;
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = freq;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(level, start + 0.015);
    env.gain.exponentialRampToValueAtTime(0.001, start + 1.3);
    osc.connect(env).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 1.4);
  });
}

/** Each swim's own soundtrack, placed on the reel's timeline, plus card chimes. */
export async function renderReelSoundtrack(reel: Reel, sampleRate = 48000): Promise<AudioBuffer | null> {
  if (typeof OfflineAudioContext === "undefined") return null;
  const { renderSoundtrack } = await import("./audio");
  const ctx = new OfflineAudioContext(2, Math.ceil(reel.total * sampleRate), sampleRate);
  chime(ctx, 0.35, 0.08, [392, 523.25, 659.25]);
  for (const seg of reel.segments) {
    const buffer = await renderSoundtrack(seg.broadcast, sampleRate);
    if (!buffer) continue;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    const end = seg.start + buffer.duration;
    gain.gain.setValueAtTime(0, seg.start);
    gain.gain.linearRampToValueAtTime(1, seg.start + FADE);
    gain.gain.setValueAtTime(1, Math.max(seg.start + FADE, end - FADE));
    gain.gain.linearRampToValueAtTime(0, end);
    src.connect(gain).connect(ctx.destination);
    src.start(seg.start);
  }
  if (reel.bests > 0) chime(ctx, reel.summaryStart + 0.4, 0.1, [523.25, 659.25, 783.99, 1046.5]);
  return ctx.startRendering();
}
