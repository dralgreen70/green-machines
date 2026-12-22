"use client";

import { useEffect, useRef, useState } from "react";
import { wideCamera } from "@/lib/race/render/camera";
import { crowdMood, finishFlash } from "@/lib/race/render/drama";
import { hallBoard } from "@/lib/race/render/hallBoard";
import { drawRaceScene, type SceneInput } from "@/lib/race/render/scene";
import { View } from "@/lib/race/render/view";
import { drawRace3D, liveStep, load3D, quality3D, setQuality3D, status3D, type Status3D } from "@/lib/race/render3d";
import { NO_ORBIT, STUDIO_VIEWS, studioShot, type Orbit, type StudioView } from "@/lib/race/render3d/cameras";
import type { Quality } from "@/lib/race/render3d/quality";
import { poolLengthFor } from "@/lib/race/events";
import { projectRace } from "@/lib/race/project";
import type { RaceModel } from "@/lib/race/types";

export interface RaceClock {
  elapsed: number;
  playing: boolean;
  speed: number;
}

export type RenderMode = "3d" | "2d";

export interface LiveRace {
  model: RaceModel;
  clock: RaceClock;
}

export function PoolCanvas({
  liveRef,
  onFrame,
  focusLane = 3,
  mode,
  onMode,
}: {
  liveRef: React.RefObject<LiveRace>;
  onFrame: (elapsed: number, playing: boolean) => void;
  /** Lane the underwater camera swims beside. */
  focusLane?: number;
  mode: RenderMode;
  onMode: (mode: RenderMode) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;
  const focusRef = useRef(focusLane);
  focusRef.current = focusLane;
  const [view, setView] = useState<StudioView>("tv");
  const viewRef = useRef(view);
  viewRef.current = view;
  const orbitRef = useRef<Orbit>({ ...NO_ORBIT });
  const [turned, setTurned] = useState(false);
  const [status, setStatus] = useState<Status3D>("loading");
  const statusRef = useRef(status);
  statusRef.current = status;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const [quality, setQuality] = useState<Quality>("standard");
  const qualityRef = useRef(quality);
  qualityRef.current = quality;
  /** Frames per second and picture size, shown on /race?perf. */
  const [speed, setSpeed] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("lanereel-quality");
      if (saved === "standard" || saved === "cinematic") setQuality3D(saved);
    } catch {
      /* private browsing: use the device's default */
    }
    setQuality(quality3D());
    if (new URLSearchParams(window.location.search).has("perf")) setSpeed("");
  }, []);
  const measuringRef = useRef(false);
  measuringRef.current = speed != null;

  const pickQuality = (next: Quality) => {
    setQuality3D(next);
    setQuality(next);
    try {
      localStorage.setItem("lanereel-quality", next);
    } catch {
      /* the choice still works for this visit */
    }
  };
  const in3D = mode === "3d" && status === "ready";

  // Choosing 2D also skips the 3D download.
  useEffect(() => {
    if (mode !== "3d") return;
    let gone = false;
    void load3D().then((ok) => {
      if (!gone) setStatus(ok ? "ready" : "unavailable");
    });
    return () => void (gone = true);
  }, [mode]);

  const resetOrbit = () => {
    orbitRef.current = { ...NO_ORBIT };
    setTurned(false);
  };
  const pick = (next: StudioView) => {
    setView(next);
    resetOrbit();
  };

  /** Drag to look around the race. */
  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (modeRef.current !== "3d" || statusRef.current !== "ready") return;
    const canvas = event.currentTarget;
    canvas.setPointerCapture(event.pointerId);
    let { clientX: x, clientY: y } = event;
    const move = (e: PointerEvent) => {
      const o = orbitRef.current;
      o.yaw += (e.clientX - x) * 0.006;
      o.tilt = Math.max(-1.2, Math.min(1.2, o.tilt + (e.clientY - y) * 0.004));
      x = e.clientX;
      y = e.clientY;
      setTurned(true);
    };
    const stop = () => {
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", stop);
      canvas.removeEventListener("pointercancel", stop);
    };
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", stop);
    canvas.addEventListener("pointercancel", stop);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const width = 1040;
    const height = 620;
    let frame = 0;
    let last = performance.now();
    let lastUi = 0;
    let onScreen = true;
    let frames = 0;
    let framesFrom = last;
    const observer = new IntersectionObserver(([entry]) => (onScreen = entry?.isIntersecting ?? true));
    observer.observe(canvas);

    const loop = (now: number) => {
      const live = liveRef.current;
      const ctx = canvas.getContext("2d");
      if (live && ctx) {
        const { clock, model } = live;
        const dt = Math.min(0.05, (now - last) / 1000);
        const projection = projectRace(model, clock.elapsed);
        if (clock.playing) {
          clock.elapsed = Math.min(
            projection.duration,
            clock.elapsed + dt * (clock.speed || 1)
          );
          if (clock.elapsed >= projection.duration - 0.001) {
            clock.elapsed = projection.duration;
            clock.playing = false;
          }
        }
        // As many pixels as the screen can show and no more: a phone needs
        // about a third of what a large desktop window does.
        const shown = (canvas.clientWidth || width) * (window.devicePixelRatio || 1);
        const dpr = Math.max(0.6, Math.min(2, shown / width));
        const pixelW = Math.floor(width * dpr);
        const pixelH = Math.floor(height * dpr);
        if (canvas.width !== pixelW || canvas.height !== pixelH) {
          canvas.width = pixelW;
          canvas.height = pixelH;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const poolLength = poolLengthFor(model.course);
        const scene: SceneInput = {
          swimmers: projection.swimmers,
          cuts: projection.cuts,
          poolLength,
          course: model.course,
          waterTime: now / 1000,
          crowd: crowdMood(model, clock.elapsed),
          board: hallBoard(model, projection, clock.elapsed),
          // The clock stops on the last touch, so don't leave the light on there.
          flash: clock.elapsed < projection.duration ? finishFlash(model, clock.elapsed) : null,
          places: new Map(
            projection.standings.filter((row) => row.finished).map((row) => [row.laneIndex, row.place])
          ),
        };
        if (onScreen) {
          const rect = { x: 0, y: 0, width, height };
          const shot = studioShot(
            viewRef.current, model, projection.swimmers, clock.elapsed,
            poolLength, width / height, focusRef.current, orbitRef.current
          );
          const flat = modeRef.current === "2d";
          if (flat || !drawRace3D(ctx, rect, scene, shot, true)) {
            if (!flat && statusRef.current === "loading") {
              ctx.fillStyle = "#04263b";
              ctx.fillRect(0, 0, width, height);
            } else {
              drawRaceScene(ctx, new View(rect, wideCamera(poolLength), "horizontal", 1.5), scene);
            }
          }
        }
        frames += 1;
        if (now - framesFrom > 1000) {
          const fps = (frames * 1000) / (now - framesFrom);
          const scale = modeRef.current === "3d" ? liveStep() : 1;
          if (measuringRef.current) setSpeed(`${fps.toFixed(0)} fps · ${Math.round(canvas.width * scale)}×${Math.round(canvas.height * scale)} · ${quality3D()}`);
          frames = 0;
          framesFrom = now;
        }
        if (now - lastUi > 70) {
          lastUi = now;
          // Notice if the browser takes 3D away (or gives it back) mid-race.
          if (modeRef.current === "3d" && statusRef.current !== "loading") {
            const current = status3D();
            if (current !== "loading" && current !== statusRef.current) setStatus(current);
            // A slow device may have been moved to Standard.
            if (quality3D() !== qualityRef.current) setQuality(quality3D());
          }
          onFrameRef.current(clock.elapsed, clock.playing);
        }
      }
      last = now;
      frame = requestAnimationFrame(loop);
    };

    frame = requestAnimationFrame(loop);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [liveRef]);

  return (
    <div className="relative">
      <canvas
        ref={canvasRef}
        onPointerDown={onPointerDown}
        onDoubleClick={resetOrbit}
        className="block aspect-[1040/620] w-full touch-pan-y bg-[#04263b]"
        style={{ cursor: in3D ? "grab" : undefined }}
        role="img"
        aria-label="Ten lane pool with animated swimmers"
      />
      {mode === "3d" && status === "loading" && (
        <p className="pointer-events-none absolute inset-0 grid place-items-center text-sm font-semibold text-sky-100">
          Filling the pool…
        </p>
      )}
      {mode === "3d" && status === "unavailable" && (
        <p role="status" className="absolute inset-x-3 top-3 rounded-xl bg-amber-300 px-3 py-2 text-sm font-semibold text-amber-950">
          3D isn&apos;t available on this device right now, so you&apos;re seeing the 2D pool.
        </p>
      )}
      {speed && (
        <p className="pointer-events-none absolute right-3 top-3 rounded-lg bg-slate-950/80 px-2 py-1 font-mono text-xs text-emerald-200">{speed}</p>
      )}
      {/* Below the picture on phones, over its corner on larger screens. */}
      <div className="flex flex-wrap items-center gap-2 bg-slate-950 p-3 sm:absolute sm:inset-x-3 sm:bottom-3 sm:bg-transparent sm:p-0">
        <div role="group" aria-label="Pool style" className="flex rounded-full bg-slate-800 sm:bg-slate-950/75 p-1 backdrop-blur">
          {(["3d", "2d"] as const).map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={mode === item}
              onClick={() => onMode(item)}
              className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                mode === item ? "bg-white text-slate-950" : "text-slate-200 hover:bg-white/10"
              }`}
            >
              {item.toUpperCase()}
            </button>
          ))}
        </div>
        {in3D && (
          <div role="group" aria-label="Camera" className="flex rounded-full bg-slate-800 max-sm:order-last sm:bg-slate-950/75 p-1 backdrop-blur">
            {STUDIO_VIEWS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={view === item.id}
                onClick={() => pick(item.id)}
                className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                  view === item.id ? "bg-emerald-400 text-emerald-950" : "text-slate-200 hover:bg-white/10"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
        {in3D && (
          <button
            type="button"
            aria-pressed={quality === "cinematic"}
            title="Glowing lights and smoother edges. Uses more battery."
            onClick={() => pickQuality(quality === "cinematic" ? "standard" : "cinematic")}
            className={`rounded-full px-3 py-2.5 text-xs font-bold backdrop-blur ${
              quality === "cinematic" ? "bg-white text-slate-950" : "bg-slate-800 text-slate-200 hover:bg-slate-900 sm:bg-slate-950/75"
            }`}
          >
            Cinematic
          </button>
        )}
        {in3D && turned && (
          <button
            type="button"
            onClick={resetOrbit}
            className="rounded-full bg-slate-950/75 px-3 py-2 text-xs font-bold text-slate-200 backdrop-blur hover:bg-slate-900"
          >
            Reset view
          </button>
        )}
      </div>
    </div>
  );
}
