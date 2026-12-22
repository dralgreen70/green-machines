import type { RaceModel } from "../types";
import { crowdBed, limiter, noiseBuffer, seeded, shouts, splash, startBeep, whistle, type CrowdBed } from "./crowd";
import { raceDrama, type Drama } from "./drama";
import { DIVE_SECONDS } from "./pose";

/** iPhones mute web pages with the ring switch unless the page asks to be a player. */
export function playThroughSilentSwitch(): void {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session) session.type = "playback";
}

type Cue = { at: number; play: (now: number) => void };

/**
 * Sound for the live race. Call `unlock` from a tap or key press, since
 * browsers only allow sound after one, then `sync` as the race clock moves.
 * It copes with pausing, scrubbing, and any playback speed.
 */
export class LiveSound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private crowd: CrowdBed | null = null;
  private noise: AudioBuffer | null = null;
  private random = seeded(99);
  private model: RaceModel | null = null;
  private drama: Drama | null = null;
  private cues: Cue[] = [];
  private last = 0;
  private finishedAt: number | null = null;
  private quietSince = 0;
  private on = true;
  private hide = () => {
    if (document.hidden) void this.ctx?.suspend();
  };

  /** Must run inside a tap or key press the first time. */
  unlock(): void {
    if (typeof AudioContext === "undefined") return;
    if (!this.ctx) {
      playThroughSilentSwitch();
      const ctx = new AudioContext();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.on ? 1 : 0;
      const limit = limiter(ctx);
      this.master.connect(limit).connect(ctx.destination);
      this.noise = noiseBuffer(ctx);
      this.crowd = crowdBed(ctx, this.noise, this.master);
      document.addEventListener("visibilitychange", this.hide);
    }
    if (this.ctx.state !== "running") void this.ctx.resume();
  }

  setOn(on: boolean): void {
    this.on = on;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.04);
  }

  private prepare(model: RaceModel): void {
    if (model === this.model) return;
    this.model = model;
    const drama = raceDrama(model);
    this.drama = drama;
    const { random } = this;
    const out = this.master!;
    const ctx = this.ctx!;
    const wet = (at: number, level: number, length: number): Cue => ({
      at,
      play: (now) => splash(ctx, this.noise!, out, now, random, level, length),
    });
    this.cues = drama.finishes.length
      ? [
          { at: 0, play: (now) => startBeep(ctx, out, now) },
          wet(DIVE_SECONDS, 0.5, 1.1),
          ...drama.turns.map((t) => wet(t, 0.12, 0.5)),
          ...drama.leadChanges.map(({ time: t }, n) => ({
            at: t + 0.1,
            play: (now: number) => {
              shouts(ctx, out, now, random, Math.min(1, 0.6 + n * 0.2));
              if (n % 2 === 1) whistle(ctx, out, now + 0.3, random, 0.9);
            },
          })),
          ...drama.finishes.map((t) => wet(t, 0.2, 0.7)),
          {
            at: drama.finishes[0]!,
            play: (now: number) => {
              shouts(ctx, out, now, random, 1);
              shouts(ctx, out, now + 0.5, random, 0.8);
              whistle(ctx, out, now + 0.4, random, 1);
            },
          },
        ]
      : [];
  }

  /** Match the sound to the race clock. Safe to call every frame. */
  sync(model: RaceModel, elapsed: number, playing: boolean): void {
    const { ctx, crowd } = this;
    if (!ctx || !crowd) return;
    const now = ctx.currentTime;
    this.prepare(model);
    const end = this.drama!.finishes.at(-1) ?? 0;

    if (!playing) {
      const done = end > 0 && elapsed >= end - 0.05 && this.last >= end - 1;
      // After the last touch the crowd keeps going, then settles.
      if (done) this.finishedAt ??= performance.now();
      else this.finishedAt = null;
      const after = this.finishedAt == null ? Infinity : (performance.now() - this.finishedAt) / 1000;
      const level = after < 7 ? 0.95 * Math.exp(-after / 3.2) : 0;
      crowd.set(level, now, 0.15);
      if (level > 0) this.quietSince = now;
      else if (ctx.state === "running" && now - this.quietSince > 3) void ctx.suspend();
      if (!done) this.last = elapsed;
      return;
    }

    this.finishedAt = null;
    this.quietSince = now;
    if (ctx.state === "suspended" && !document.hidden) void ctx.resume();
    // Starting over counts from just before the beep; any other jump is a scrub.
    if (elapsed < this.last || (this.last === 0 && elapsed < 0.5)) this.last = elapsed < 0.5 ? -1 : elapsed;
    const from = elapsed - this.last > 1.6 ? elapsed : this.last;
    for (const cue of this.cues) if (cue.at > from && cue.at <= elapsed) cue.play(now + 0.01);
    this.last = elapsed;
    crowd.set(this.drama!.excitement(elapsed), now);
  }

  dispose(): void {
    document.removeEventListener("visibilitychange", this.hide);
    void this.ctx?.close();
    this.ctx = null;
    this.crowd = null;
  }
}
