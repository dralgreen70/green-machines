"use client";

import { useEffect, useRef } from "react";
import { wideCamera } from "@/lib/race/render/camera";
import { drawRaceScene } from "@/lib/race/render/scene";
import { View } from "@/lib/race/render/view";
import { poolLengthFor } from "@/lib/race/events";
import { projectRace } from "@/lib/race/project";
import type { RaceModel } from "@/lib/race/types";

export interface RaceClock {
  elapsed: number;
  playing: boolean;
  speed: number;
}

export interface LiveRace {
  model: RaceModel;
  clock: RaceClock;
}

export function PoolCanvas({
  liveRef,
  onFrame,
}: {
  liveRef: React.RefObject<LiveRace>;
  onFrame: (elapsed: number, playing: boolean) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const width = 1040;
    const height = 620;
    let frame = 0;
    let last = performance.now();
    let lastUi = 0;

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
        const dpr = window.devicePixelRatio || 1;
        const pixelW = Math.floor(width * dpr);
        const pixelH = Math.floor(height * dpr);
        if (canvas.width !== pixelW || canvas.height !== pixelH) {
          canvas.width = pixelW;
          canvas.height = pixelH;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const poolLength = poolLengthFor(model.course);
        const view = new View({ x: 0, y: 0, width, height }, wideCamera(poolLength), "horizontal", 1.5);
        drawRaceScene(ctx, view, {
          swimmers: projection.swimmers,
          cuts: projection.cuts,
          poolLength,
          course: model.course,
          waterTime: now / 1000,
          places: new Map(
            projection.standings.filter((row) => row.finished).map((row) => [row.laneIndex, row.place])
          ),
        });
        if (now - lastUi > 70) {
          lastUi = now;
          onFrameRef.current(clock.elapsed, clock.playing);
        }
      }
      last = now;
      frame = requestAnimationFrame(loop);
    };

    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [liveRef]);

  return (
    <canvas
      ref={canvasRef}
      className="block h-auto w-full"
      aria-label="Ten lane pool with animated swimmers"
    />
  );
}
