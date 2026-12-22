"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { drawBroadcastFrame, prepareBroadcast } from "@/lib/race/render/broadcast";
import { load3D } from "@/lib/race/render3d";
import { renderSoundtrack } from "@/lib/race/render/audio";
import { playThroughSilentSwitch } from "@/lib/race/render/liveSound";
import { demoRaceModel } from "@/lib/home/demo";

/**
 * The homepage's looping demo race, drawn live by the same renderer as the
 * Race Studio and the exported videos. Silent until someone turns the sound
 * on, and paused when off screen or when the visitor prefers reduced motion.
 */
export default function HeroReel() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const broadcast = useMemo(
    () => prepareBroadcast(demoRaceModel(), 1, { intro: 2.1, outro: 4, maxRaceSeconds: 27, highlight: true }),
    []
  );
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(true);
  const timeRef = useRef(0);
  /** The soundtrack, looping with the picture once someone turns it on. */
  const audioRef = useRef<{ ctx: AudioContext; startedAt: number } | null>(null);
  const [sound, setSound] = useState<"off" | "loading" | "on">("off");

  // Reduced motion: hold on the finish instead of playing.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      timeRef.current = broadcast.timeline.raceEndsAt + 2;
      setPaused(true);
    }
  }, [broadcast]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.1 });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  useEffect(() => () => void audioRef.current?.ctx.close(), []);
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || sound !== "on") return;
    if (paused || !visible) void audio.ctx.suspend();
    else void audio.ctx.resume();
  }, [paused, visible, sound]);

  const toggleSound = async () => {
    if (sound === "loading") return;
    if (sound === "on") {
      void audioRef.current?.ctx.close();
      audioRef.current = null;
      setSound("off");
      return;
    }
    // The context has to start inside the tap; the soundtrack follows.
    playThroughSilentSwitch();
    const ctx = new AudioContext();
    void ctx.resume();
    setSound("loading");
    const buffer = await renderSoundtrack(broadcast).catch(() => null);
    if (!buffer) {
      void ctx.close();
      setSound("off");
      return;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(ctx.destination);
    const startedAt = ctx.currentTime + 0.05;
    source.start(startedAt);
    // From the top, so they hear the start.
    timeRef.current = 0;
    audioRef.current = { ctx, startedAt };
    setPaused(false);
    setSound("on");
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const draw = () => drawBroadcastFrame(ctx, broadcast, { width: canvas.width, height: canvas.height, videoTime: timeRef.current, live: true });
    draw();
    // A paused hero still needs one good frame once the 3D scene arrives.
    let gone = false;
    void load3D().then(() => {
      if (!gone) draw();
    });
    if (paused || !visible) return () => void (gone = true);
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const audio = audioRef.current;
      // With sound on, the picture follows the sound.
      timeRef.current = audio
        ? Math.max(0, audio.ctx.currentTime - audio.startedAt) % broadcast.timeline.total
        : (timeRef.current + Math.min(0.1, (now - last) / 1000)) % broadcast.timeline.total;
      last = now;
      draw();
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
    };
  }, [broadcast, paused, visible]);

  return (
    <div className="relative">
      <canvas
        ref={canvasRef}
        width={720}
        height={1280}
        className="block aspect-[9/16] w-full rounded-[1.6rem] bg-slate-900"
        role="img"
        aria-label="Demo replay: six swimmers in a 100 yard freestyle final. The lead changes after each turn, and the winner comes from behind on the last length."
      />
      <button
        type="button"
        aria-pressed={sound === "on"}
        onClick={() => void toggleSound()}
        className="absolute bottom-3 left-3 h-10 rounded-full bg-black/55 px-4 text-sm font-bold text-white backdrop-blur hover:bg-black/70"
      >
        {sound === "on" ? "Sound off" : sound === "loading" ? "One moment…" : "Tap for sound"}
      </button>
      <button
        type="button"
        onClick={() => setPaused((p) => !p)}
        className="absolute bottom-3 right-3 flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur hover:bg-black/70"
        aria-label={paused ? "Play the demo" : "Pause the demo"}
      >
        {paused ? (
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden>
            <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden>
            <rect x="6" y="5" width="4" height="14" rx="1" />
            <rect x="14" y="5" width="4" height="14" rx="1" />
          </svg>
        )}
      </button>
    </div>
  );
}
