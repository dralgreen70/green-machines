"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { load3D } from "@/lib/race/render3d";

/** Something the player can show: the whole reel, or one swim. */
export interface Clip {
  key: string;
  title: string;
  total: number;
  /** Where a paused, unplayed clip rests: a frame worth looking at. */
  posterTime: number;
  draw(ctx: CanvasRenderingContext2D, width: number, height: number, videoTime: number): void;
  soundtrack(): Promise<AudioBuffer | null>;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export default function ClipPlayer({ clip }: { clip: Clip }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [time, setTime] = useState(clip.posterTime);
  const [playing, setPlaying] = useState(false);
  const [sound, setSound] = useState(true);
  const [loadingSound, setLoadingSound] = useState(false);
  const audioRef = useRef<{ ctx: AudioContext; buffers: Map<string, AudioBuffer | null> } | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const playRef = useRef<{ wallStart: number; from: number } | null>(null);
  const timeRef = useRef(time);
  timeRef.current = time;

  const stopAudio = useCallback(() => {
    try {
      sourceRef.current?.stop();
    } catch {
      /* already stopped */
    }
    sourceRef.current = null;
  }, []);

  // A new clip starts paused on its poster frame.
  useEffect(() => {
    stopAudio();
    setPlaying(false);
    setTime(clip.posterTime);
  }, [clip, stopAudio]);

  useEffect(() => stopAudio, [stopAudio]);

  // The 3D scene loads after the page; redraw the still frame when it's in.
  const [stageReady, setStageReady] = useState(false);
  useEffect(() => {
    let gone = false;
    void load3D().then(() => {
      if (!gone) setStageReady(true);
    });
    return () => void (gone = true);
  }, []);

  // Draw whenever the time changes.
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) clip.draw(ctx, canvas.width, canvas.height, time);
  }, [clip, time, stageReady]);

  // Advance while playing.
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = (now: number) => {
      const state = playRef.current;
      if (!state) return;
      const t = state.from + (now - state.wallStart) / 1000;
      if (t >= clip.total) {
        setTime(clip.total);
        setPlaying(false);
        stopAudio();
        return;
      }
      setTime(t);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, clip, stopAudio]);

  const startAudio = useCallback(
    async (from: number): Promise<void> => {
      if (typeof AudioContext === "undefined") return;
      if (!audioRef.current) audioRef.current = { ctx: new AudioContext(), buffers: new Map() };
      const audio = audioRef.current;
      await audio.ctx.resume();
      if (!audio.buffers.has(clip.key)) {
        setLoadingSound(true);
        try {
          audio.buffers.set(clip.key, await clip.soundtrack());
        } catch {
          audio.buffers.set(clip.key, null);
        } finally {
          setLoadingSound(false);
        }
      }
      const buffer = audio.buffers.get(clip.key);
      if (!buffer) return;
      stopAudio();
      const src = audio.ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(audio.ctx.destination);
      src.start(0, Math.min(from, buffer.duration));
      sourceRef.current = src;
    },
    [clip, stopAudio]
  );

  const play = useCallback(
    async (fromTime?: number) => {
      let from = fromTime ?? timeRef.current;
      if (from >= clip.total - 0.05 || from === clip.posterTime) from = 0;
      if (sound) await startAudio(from);
      playRef.current = { wallStart: performance.now(), from };
      setTime(from);
      setPlaying(true);
    },
    [clip, sound, startAudio]
  );

  const pause = useCallback(() => {
    stopAudio();
    setPlaying(false);
  }, [stopAudio]);

  const seek = (t: number) => {
    setTime(t);
    if (playing) {
      playRef.current = { wallStart: performance.now(), from: t };
      if (sound) void startAudio(t);
    }
  };

  const toggleSound = () => {
    const next = !sound;
    setSound(next);
    if (!next) stopAudio();
    else if (playing) {
      void startAudio(timeRef.current);
    }
  };

  return (
    <div className="flex flex-col items-center gap-3">
      <button
        type="button"
        onClick={() => (playing ? pause() : void play())}
        className="group relative block overflow-hidden rounded-3xl border border-slate-700 bg-slate-950 shadow-2xl shadow-emerald-950/40"
        aria-label={playing ? `Pause ${clip.title}` : `Play ${clip.title}`}
      >
        <canvas ref={canvasRef} width={540} height={960} className="block h-auto w-[300px] sm:w-[340px]" />
        {!playing && (
          <span className="absolute inset-0 flex items-end justify-end p-3 transition">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-400 text-3xl text-emerald-950 shadow-xl ring-4 ring-slate-950/40">
              {loadingSound ? "…" : "▶"}
            </span>
          </span>
        )}
      </button>
      <div className="flex w-[300px] items-center gap-3 text-xs font-semibold text-slate-400 sm:w-[340px]">
        <span className="w-9 tabular-nums">{clock(time)}</span>
        <input
          type="range"
          min={0}
          max={clip.total}
          step={0.05}
          value={time}
          onChange={(e) => seek(Number(e.target.value))}
          className="flex-1 accent-emerald-400"
          aria-label="Scrub"
        />
        <span className="w-9 text-right tabular-nums">{clock(clip.total)}</span>
        <button
          type="button"
          onClick={toggleSound}
          className="rounded-full bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700"
          aria-pressed={sound}
          aria-label={sound ? "Mute" : "Unmute"}
        >
          {sound ? "🔊" : "🔇"}
        </button>
      </div>
    </div>
  );
}
