import { DIVE_SECONDS } from "./pose";
import type { Broadcast } from "./broadcast";
import { crowdBed, limiter, noiseBuffer, seeded, shouts, splash, startBeep, whistle } from "./crowd";
import { raceDrama } from "./drama";

/**
 * A soundtrack synthesised offline so it lines up frame-exactly with the
 * exported video: a crowd that reacts to the race, start beep, splashes, chime.
 * No audio files are shipped.
 */
export async function renderSoundtrack(b: Broadcast, sampleRate = 48000): Promise<AudioBuffer | null> {
  if (typeof OfflineAudioContext === "undefined") return null;
  const { timeline } = b;
  const total = timeline.total;
  const ctx = new OfflineAudioContext(2, Math.ceil(total * sampleRate), sampleRate);

  const master = limiter(ctx);
  master.connect(ctx.destination);
  const noise = noiseBuffer(ctx);
  const random = seeded(4321);
  const start = timeline.intro;
  const drama = raceDrama(b.model);
  const skipped = (t: number) => timeline.cut != null && t > timeline.cut.from && t < timeline.cut.to;

  // The crowd: settling before the start, then reacting to the race.
  const crowd = crowdBed(ctx, noise, master);
  crowd.set(0.16, 0, 0.3);
  crowd.set(0.03, Math.max(0, start - 1.1), 0.25);
  for (let v = start; v < timeline.raceEndsAt; v += 0.2) crowd.set(drama.excitement(timeline.raceTimeAt(v)), v);
  for (let v = timeline.raceEndsAt, k = 0; v < total - 0.8; v += 0.4, k += 1) crowd.set(Math.max(0.12, 0.95 - k * 0.05), v, 0.3);
  crowd.set(0, Math.max(0, total - 0.8), 0.2);

  drama.leadChanges.forEach(({ time: t }, n) => {
    if (skipped(t)) return;
    const at = timeline.videoTimeAt(t) + 0.12;
    shouts(ctx, master, at, random, Math.min(1, 0.6 + n * 0.2));
    if (n % 2 === 1) whistle(ctx, master, at + 0.3, random, 0.9);
  });
  if (b.finishes[0]) {
    const at = timeline.videoTimeAt(b.finishes[0].time);
    shouts(ctx, master, at, random, 1);
    shouts(ctx, master, at + 0.5, random, 0.8);
    whistle(ctx, master, at + 0.4, random, 1);
  }

  startBeep(ctx, master, start);
  const wet = (t: number, level: number, length: number) => {
    const at = timeline.videoTimeAt(t);
    if (!skipped(t) && at >= 0 && at <= total) splash(ctx, noise, master, at, random, level, length);
  };
  wet(DIVE_SECONDS, 0.5, 1.1);
  for (const wall of b.walls.slice(0, -1)) wet(wall.time, 0.22, 0.5);
  for (const finish of b.finishes) wet(finish.time, 0.22, 0.7);

  // Results chime: a bright major arpeggio.
  const chimeAt = timeline.raceEndsAt + 0.55;
  [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
    const at = chimeAt + i * 0.11;
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = freq;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(0.12, at + 0.015);
    env.gain.exponentialRampToValueAtTime(0.001, at + 1.4);
    osc.connect(env).connect(master);
    osc.start(at);
    osc.stop(at + 1.5);
  });

  return ctx.startRendering();
}
