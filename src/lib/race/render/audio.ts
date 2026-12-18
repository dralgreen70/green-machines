import { DIVE_SECONDS } from "./pose";
import type { Broadcast } from "./broadcast";

/**
 * A soundtrack synthesised offline so it lines up frame-exactly with the
 * exported video: crowd bed, start beep, splashes, finish roar, results chime.
 * No audio files are shipped.
 */
export async function renderSoundtrack(b: Broadcast, sampleRate = 48000): Promise<AudioBuffer | null> {
  if (typeof OfflineAudioContext === "undefined") return null;
  const { timeline } = b;
  const total = timeline.total;
  const ctx = new OfflineAudioContext(2, Math.ceil(total * sampleRate), sampleRate);

  const noise = ctx.createBuffer(2, sampleRate * 2, sampleRate);
  for (let ch = 0; ch < 2; ch += 1) {
    const data = noise.getChannelData(ch);
    let seed = 1234 + ch * 77;
    for (let i = 0; i < data.length; i += 1) {
      seed = (seed * 16807) % 2147483647;
      data[i] = (seed / 2147483647) * 2 - 1;
    }
  }
  const master = ctx.createDynamicsCompressor();
  master.threshold.value = -14;
  master.ratio.value = 3;
  master.connect(ctx.destination);

  const loopNoise = () => {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    return src;
  };

  // Crowd bed: band-limited noise with a slow murmur, swelling into the finish.
  const crowd = loopNoise();
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = 900;
  band.Q.value = 0.5;
  const crowdGain = ctx.createGain();
  const murmur = ctx.createOscillator();
  murmur.frequency.value = 0.7;
  const murmurDepth = ctx.createGain();
  murmurDepth.gain.value = 0.015;
  murmur.connect(murmurDepth).connect(crowdGain.gain);
  crowd.connect(band).connect(crowdGain).connect(master);
  const g = crowdGain.gain;
  const start = timeline.intro;
  const first = b.finishes[0] ? timeline.videoTimeAt(b.finishes[0].time) : timeline.raceEndsAt;
  const last = timeline.raceEndsAt;
  g.setValueAtTime(0.035, 0);
  g.linearRampToValueAtTime(0.012, start - 0.9);
  g.linearRampToValueAtTime(0.012, start);
  g.linearRampToValueAtTime(0.07, start + 1.2);
  g.linearRampToValueAtTime(0.09, Math.max(start + 1.3, first - 3));
  g.linearRampToValueAtTime(0.24, first);
  g.linearRampToValueAtTime(0.16, Math.max(first + 0.1, last));
  g.linearRampToValueAtTime(0.11, last + 2);
  g.linearRampToValueAtTime(0, total);
  crowd.start(0);
  murmur.start(0);

  // Start signal.
  const beep = ctx.createOscillator();
  beep.type = "square";
  beep.frequency.value = 880;
  const beepTone = ctx.createBiquadFilter();
  beepTone.type = "lowpass";
  beepTone.frequency.value = 2600;
  const beepGain = ctx.createGain();
  beepGain.gain.setValueAtTime(0, start);
  beepGain.gain.linearRampToValueAtTime(0.22, start + 0.01);
  beepGain.gain.setValueAtTime(0.22, start + 0.42);
  beepGain.gain.linearRampToValueAtTime(0, start + 0.46);
  beep.connect(beepTone).connect(beepGain).connect(master);
  beep.start(start);
  beep.stop(start + 0.5);

  const splash = (at: number, level: number, length = 0.6) => {
    if (at < 0 || at > total) return;
    const src = loopNoise();
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 500;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(6000, at);
    lp.frequency.exponentialRampToValueAtTime(900, at + length);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(level, at + 0.02);
    env.gain.exponentialRampToValueAtTime(0.001, at + length);
    src.connect(hp).connect(lp).connect(env).connect(master);
    src.start(at, Math.random() * 1.5);
    src.stop(at + length + 0.05);
  };

  splash(timeline.videoTimeAt(DIVE_SECONDS), 0.5, 1.1);
  const skipped = (t: number) => timeline.cut != null && t > timeline.cut.from && t < timeline.cut.to;
  for (const wall of b.walls.slice(0, -1)) {
    if (!skipped(wall.time)) splash(timeline.videoTimeAt(wall.time), 0.22, 0.5);
  }
  for (const finish of b.finishes) splash(timeline.videoTimeAt(finish.time), 0.3, 0.7);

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
