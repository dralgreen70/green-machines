"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatTime } from "@/lib/utils";
import { renderSoundtrack } from "@/lib/race/render/audio";
import { drawBroadcastFrame, prepareBroadcast } from "@/lib/race/render/broadcast";
import { load3D } from "@/lib/race/render3d";
import { shareOrigin } from "@/lib/site";
import { drawReelFrame, prepareReel, renderReelSoundtrack, swimBadge } from "@/lib/race/render/reel";
import { exportHighlightReel, exportRecapSwim } from "@/lib/race/exportVideo";
import {
  eventInfo,
  meetDates,
  raceModelFor,
  reelSwims,
  slugify,
  type MeetRecap,
  type RecapSwim,
  type RecapSwimmer,
} from "@/lib/recap/recap";

interface OtherMeet {
  slug: string;
  meetName: string;
  startDate: string;
  bests: number;
}

/** Something the player can show: the whole reel, or one swim. */
interface Clip {
  key: string;
  title: string;
  total: number;
  /** Where a paused, unplayed clip rests: a frame worth looking at. */
  posterTime: number;
  draw(ctx: CanvasRenderingContext2D, width: number, height: number, videoTime: number): void;
  soundtrack(): Promise<AudioBuffer | null>;
}

function downloadBlob(blob: Blob, filename: string) {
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

function ClipPlayer({ clip }: { clip: Clip }) {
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

function badgeClass(tone: "best" | "first" | "plain"): string {
  if (tone === "best") return "bg-emerald-500 text-emerald-950";
  if (tone === "first") return "bg-sky-500/20 text-sky-200";
  return "bg-slate-700/60 text-slate-300";
}

export default function MeetRecapView({
  swimmer,
  displayName,
  meet,
  otherMeets,
}: {
  swimmer: RecapSwimmer;
  displayName: string;
  meet: MeetRecap;
  otherMeets: OtherMeet[];
}) {
  const reelPicks = useMemo(() => reelSwims(meet, 3), [meet]);
  const reelClip = useMemo<Clip>(() => {
    const reel = prepareReel(swimmer, meet, reelPicks);
    return {
      key: "reel",
      title: "Highlight reel",
      total: reel.total,
      posterTime: 2.4,
      draw: (ctx, width, height, videoTime) => drawReelFrame(ctx, reel, { width, height, videoTime, live: true }),
      soundtrack: () => renderReelSoundtrack(reel),
    };
  }, [swimmer, meet, reelPicks]);

  const swimClip = useCallback(
    (swim: RecapSwim): Clip => {
      const b = prepareBroadcast(raceModelFor(swimmer, swim), 1);
      return {
        key: `swim-${swim.time.id}`,
        title: eventInfo(swim.time).title,
        total: b.timeline.total,
        posterTime: b.timeline.raceEndsAt + 2.4,
        draw: (ctx, width, height, videoTime) => drawBroadcastFrame(ctx, b, { width, height, videoTime, live: true }),
        soundtrack: () => renderSoundtrack(b),
      };
    },
    [swimmer]
  );

  const [clip, setClip] = useState<Clip>(reelClip);
  useEffect(() => setClip(reelClip), [reelClip]);

  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const playerRef = useRef<HTMLDivElement>(null);

  const base = `${slugify(swimmer.firstName)}-${meet.slug}`;

  const runExport = async (key: string, job: (onProgress: (r: number) => void) => Promise<{ blob: Blob; filename: string; message: string; notice?: string }>) => {
    if (busy) return;
    setBusy(key);
    setProgress(0);
    setMessage("");
    setNotice("");
    try {
      const result = await job(setProgress);
      downloadBlob(result.blob, result.filename);
      setMessage(result.message);
      setNotice(result.notice ?? "");
    } catch (error) {
      console.error(error);
      setMessage("That video didn't finish. Try again, or use Chrome, Edge, or Safari.");
    } finally {
      setBusy(null);
    }
  };

  const downloadReel = () =>
    runExport("reel", (onProgress) => exportHighlightReel(swimmer, meet, reelPicks, onProgress, `${base}-recap`));

  const downloadSwim = (swim: RecapSwim) =>
    runExport(`swim-${swim.time.id}`, (onProgress) =>
      exportRecapSwim(raceModelFor(swimmer, swim), onProgress, `${base}-${slugify(swim.time.eventName)}`)
    );

  const watch = (swim: RecapSwim) => {
    setClip(swimClip(swim));
    playerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const share = async () => {
    const url = `${shareOrigin(window.location.origin)}${window.location.pathname}`;
    const title = `${displayName} at ${meet.meetName}`;
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the person closed the share sheet */
    }
  };

  const tiles = [
    { value: String(meet.swims.length), label: meet.swims.length === 1 ? "Swim" : "Swims", accent: false },
    { value: String(meet.bests), label: meet.bests === 1 ? "New best time" : "New best times", accent: meet.bests > 0 },
    {
      value: meet.totalDrop > 0 ? `-${meet.totalDrop.toFixed(2)}s` : "—",
      label: "Time dropped",
      accent: meet.totalDrop > 0,
    },
  ];

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-6xl px-4 pb-16 pt-8">
        <Link href="/recap" className="text-sm font-semibold text-emerald-300 hover:text-emerald-200">
          ← All recaps
        </Link>
        <header className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.3em] text-emerald-300">Meet recap</p>
            <h1 className="mt-1 text-4xl font-black tracking-tight sm:text-5xl">{displayName}</h1>
            <p className="mt-2 text-lg font-semibold text-slate-200">{meet.meetName}</p>
            <p className="text-slate-400">{meetDates(meet.startDate, meet.endDate)}</p>
          </div>
          <button
            type="button"
            onClick={share}
            className="self-start rounded-full border border-slate-700 px-4 py-2 text-sm font-bold text-slate-100 hover:border-emerald-400 sm:self-auto"
          >
            {copied ? "Link copied ✓" : "Share this recap"}
          </button>
        </header>

        <div className="mt-6 grid grid-cols-3 gap-2 sm:gap-3">
          {tiles.map((tile) => (
            <div
              key={tile.label}
              className={`rounded-2xl border p-4 ${tile.accent ? "border-emerald-500/40 bg-emerald-500/10" : "border-slate-800 bg-slate-900/70"}`}
            >
              <div className={`font-mono text-2xl font-black sm:text-4xl ${tile.accent ? "text-emerald-300" : "text-slate-50"}`}>
                {tile.value}
              </div>
              <div className="mt-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 sm:text-xs">{tile.label}</div>
            </div>
          ))}
        </div>

        <div className="mt-8 grid gap-8 lg:grid-cols-[auto_1fr]">
          <div ref={playerRef} className="scroll-mt-20 lg:sticky lg:top-20 lg:self-start">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-lg font-extrabold">{clip.title}</h2>
              {clip.key !== "reel" && (
                <button
                  type="button"
                  onClick={() => setClip(reelClip)}
                  className="text-sm font-semibold text-emerald-300 hover:text-emerald-200"
                >
                  Back to the reel
                </button>
              )}
            </div>
            <ClipPlayer clip={clip} />
            <div className="mt-4 flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={downloadReel}
                disabled={busy != null}
                className="w-[300px] rounded-full bg-emerald-400 px-5 py-3 font-black text-emerald-950 shadow-lg hover:bg-emerald-300 disabled:opacity-60 sm:w-[340px]"
              >
                {busy === "reel" ? `Making the reel… ${Math.round(progress * 100)}%` : "Download the highlight reel"}
              </button>
              {notice && (
                <p role="status" className="w-[300px] rounded-xl bg-amber-300 px-3 py-2 text-center text-sm font-semibold text-amber-950 sm:w-[340px]">
                  {notice}
                </p>
              )}
              <p className="w-[300px] text-center text-xs text-slate-400 sm:w-[340px]">
                {message ||
                  `A 9:16 video with sound, made right in your browser. ${reelPicks.length} ${reelPicks.length === 1 ? "swim" : "swims"}, each racing the old best.`}
              </p>
            </div>
          </div>

          <section aria-labelledby="swims-heading">
            <h2 id="swims-heading" className="mb-3 text-lg font-extrabold">
              Every swim
            </h2>
            <ul className="space-y-3">
              {meet.swims.map((swim) => {
                const badge = swimBadge(swim);
                const key = `swim-${swim.time.id}`;
                const info = eventInfo(swim.time);
                return (
                  <li
                    key={swim.time.id}
                    className={`rounded-2xl border p-4 ${swim.isBest ? "border-emerald-500/40 bg-emerald-500/[0.07]" : "border-slate-800 bg-slate-900/70"} ${clip.key === key ? "ring-2 ring-emerald-400" : ""}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="font-extrabold text-slate-50">{info.title}</h3>
                        <p className="text-xs font-semibold text-slate-400">
                          {info.course}
                          {swim.previousBest
                            ? ` · Old best ${formatTime(swim.previousBest.timeInSeconds)}`
                            : " · First time swimming it"}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-2xl font-black text-slate-50">
                          {formatTime(swim.time.timeInSeconds)}
                        </span>
                        {badge.text && (
                          <span className={`rounded-full px-2.5 py-1 text-xs font-black ${badgeClass(badge.tone)}`}>
                            {badge.tone === "best" ? `${badge.text}s best` : badge.text}
                          </span>
                        )}
                      </div>
                    </div>
                    {info.distance != null && (
                      <div className="mt-3 flex flex-wrap gap-2 text-sm font-bold">
                        <button
                          type="button"
                          onClick={() => watch(swim)}
                          className="rounded-full bg-slate-800 px-3 py-1.5 text-slate-100 hover:bg-slate-700"
                        >
                          ▶ Watch{swim.previousBest ? " vs old best" : ""}
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadSwim(swim)}
                          disabled={busy != null}
                          className="rounded-full border border-slate-700 px-3 py-1.5 text-slate-200 hover:border-emerald-400 disabled:opacity-60"
                        >
                          {busy === key ? `Making… ${Math.round(progress * 100)}%` : "Download video"}
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            {otherMeets.length > 0 && (
              <div className="mt-10">
                <h2 className="mb-3 text-lg font-extrabold">More from {displayName}</h2>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {otherMeets.map((m) => (
                    <li key={m.slug}>
                      <Link
                        href={`/recap/${swimmer.id}/${m.slug}`}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 text-sm hover:border-emerald-400/60"
                      >
                        <span className="truncate font-semibold">{m.meetName}</span>
                        <span className="shrink-0 text-xs text-slate-400">
                          {m.startDate.slice(0, 7)}
                          {m.bests > 0 ? ` · ${m.bests}★` : ""}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
