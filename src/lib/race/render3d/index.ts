import type { SceneInput } from "../render/scene";
import { roundRect } from "../render/shapes";
import type { Rect } from "../render/view";
import type { Shot } from "./cameras";
import { defaultQuality, frameQuality, realReflections, type Quality } from "./quality";
import type { HeadPoint, RaceStage } from "./stage";

/**
 * Loads the 3D stage only in the browser and only when a race is shown, so
 * pages without a race don't download it. Devices without WebGL keep the
 * original flat drawing.
 */
let stage: RaceStage | null = null;
let loading: Promise<boolean> | null = null;
let failed = false;

export function load3D(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  loading ??= import("./stage")
    .then((m) => {
      stage = new m.RaceStage();
      return true;
    })
    .catch((error) => {
      console.warn("3D view unavailable, using the flat pool instead", error);
      failed = true;
      return false;
    });
  return loading;
}

export type Status3D = "loading" | "ready" | "unavailable";

export function status3D(): Status3D {
  if (failed || stage?.lost) return "unavailable";
  if (stage) return "ready";
  void load3D();
  return "loading";
}

/** Call when an export finishes: shrinks graphics memory back to the live view. */
export function release3D(): void {
  // Exporting makes live frames look slow, so start judging speed afresh.
  slowFrames = 0;
  plainWater = false;
  step = 0;
  if (!stage || stage.lost) return;
  try {
    stage.trim();
  } catch (error) {
    console.warn("Could not trim the 3D canvas", error);
  }
}

/* ---- Standard or Cinematic ---- */
const touchDevice = () => typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches === true;
let quality: Quality | null = null;
/** The viewer picked it, so slow frames don't switch it off. */
let picked = false;

export function quality3D(): Quality {
  if (!quality) {
    const nav = typeof navigator === "undefined" ? undefined : (navigator as Navigator & { deviceMemory?: number });
    quality = defaultQuality({ touch: touchDevice(), cores: nav?.hardwareConcurrency, memory: nav?.deviceMemory });
  }
  return quality;
}

export function setQuality3D(next: Quality): void {
  quality = next;
  picked = true;
  slowFrames = 0;
  plainWater = false;
  step = 0;
  if (next === "standard") release3D();
}

/** For the on-screen speed readout. */
export function liveStep(): number {
  return STEPS[step]!;
}

/* Live views drop their internal resolution when a device can't keep up. */
const STEPS = [1, 0.8, 0.62, 0.48];
let step = 0;
let slowFrames = 0;
/** Real reflections were dropped to keep up. */
let plainWater = false;
let lastLive = 0;

function liveScale(): number {
  const now = performance.now();
  const gap = now - lastLive;
  lastLive = now;
  if (gap > 30 && gap < 400) slowFrames += 1;
  else slowFrames = Math.max(0, slowFrames - 0.5);
  if (slowFrames > 24 && !picked && quality3D() === "cinematic") {
    // The glow goes before any sharpness does.
    quality = "standard";
    plainWater = true;
    slowFrames = 0;
  } else if (slowFrames > 24 && quality3D() === "standard" && !plainWater && !touchDevice()) {
    // Then the real reflections.
    plainWater = true;
    slowFrames = 0;
  } else if (slowFrames > 24 && step < STEPS.length - 1) {
    step += 1;
    slowFrames = 0;
  }
  return STEPS[step]!;
}

/** Draw the race into `rect` of a 2D canvas, with name tags on top. */
export function drawRace3D(
  ctx: CanvasRenderingContext2D, rect: Rect, input: SceneInput, shot: Shot, live = false
): boolean {
  if (status3D() !== "ready" || !stage) return false;
  const t = ctx.getTransform();
  const scale = live ? liveScale() : 1;
  const width = Math.max(2, Math.round(rect.width * Math.abs(t.a) * scale));
  const height = Math.max(2, Math.round(rect.height * Math.abs(t.d) * scale));
  let result: ReturnType<RaceStage["render"]>;
  try {
    const drawn = frameQuality(quality3D(), live, touchDevice());
    result = stage.render(input, shot, width, height, drawn, realReflections(drawn, touchDevice(), live && plainWater));
  } catch (error) {
    console.warn("3D drawing failed, using the flat pool instead", error);
    failed = true;
    return false;
  }
  // The picture sits in the bottom-left of the WebGL canvas.
  ctx.drawImage(stage.canvas, 0, stage.canvas.height - height, width, height, rect.x, rect.y, rect.width, rect.height);
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.width, rect.height);
  ctx.clip();
  const unit = Math.min(rect.width, rect.height);
  if (input.labels !== "none") input.cuts.forEach((cut, i) => tag(ctx, rect, result.cuts[i]!, cut.label.toUpperCase(), "cut", "#facc15", unit));
  if (input.labels !== "none") {
    input.swimmers.forEach((s, i) => {
      const place = input.places?.get(s.laneIndex);
      if (s.progress.finished && !s.ghost && place != null && input.medals !== false) medal(ctx, rect, result.tags[i]!, place, unit);
      else tag(ctx, rect, result.tags[i]!, s.ghost ? s.name : s.name.toUpperCase(), s.ghost ? "ghost" : "real", s.color, unit);
    });
  }
  ctx.restore();
  return true;
}

const MEDALS = ["#facc15", "#e2e8f0", "#f59e0b"];

function medal(ctx: CanvasRenderingContext2D, rect: Rect, at: HeadPoint, place: number, unit: number): void {
  if (!at.visible) return;
  const r = Math.max(9, unit * 0.026);
  const x = rect.x + at.x * rect.width;
  const y = rect.y + at.y * rect.height - r;
  ctx.save();
  ctx.shadowColor = "rgba(2,6,23,0.5)";
  ctx.shadowBlur = r * 0.6;
  ctx.fillStyle = MEDALS[place - 1] ?? "#cbd5e1";
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#0f172a";
  ctx.font = `900 ${r * 1.15}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(place), x, y + r * 0.05);
  ctx.restore();
}

function tag(
  ctx: CanvasRenderingContext2D, rect: Rect, at: HeadPoint, text: string,
  kind: "real" | "ghost" | "cut", color: string, unit: number
): void {
  if (!at.visible || !text) return;
  const font = Math.max(9, Math.min(unit * 0.034, Math.max(unit * 0.021, rect.height * at.scale * 0.2)));
  ctx.save();
  ctx.font = `800 ${font}px system-ui, sans-serif`;
  const dot = kind === "real" ? font * 0.75 : 0;
  const w = ctx.measureText(text).width + font * 1.1 + dot;
  const h = font * 1.55;
  const stem = font * 0.55;
  const cx = rect.x + at.x * rect.width;
  const bottom = rect.y + at.y * rect.height;
  const x = Math.max(rect.x + 4, Math.min(rect.x + rect.width - w - 4, cx - w / 2));
  const y = bottom - stem - h;
  const fill = kind === "cut" ? "#facc15" : kind === "ghost" ? "rgba(12,74,110,0.62)" : "rgba(2,6,23,0.8)";
  ctx.fillStyle = fill;
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fill();
  if (kind !== "cut") {
    ctx.beginPath();
    ctx.moveTo(cx - stem * 0.6, y + h - 0.5);
    ctx.lineTo(cx + stem * 0.6, y + h - 0.5);
    ctx.lineTo(cx, bottom);
    ctx.fill();
  }
  if (kind === "real") {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x + h * 0.48, y + h / 2, font * 0.33, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = kind === "cut" ? "#1c1917" : kind === "ghost" ? "#e0f2fe" : "#f8fafc";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + font * 0.55 + dot, y + h / 2 + font * 0.04);
  ctx.restore();
}
