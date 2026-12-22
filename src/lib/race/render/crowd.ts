/**
 * Pool sounds made from scratch, so no audio files are shipped. The live race
 * and the exported videos build the same crowd from these parts.
 */

export type Random = () => number;

/** Repeatable randomness, so an export sounds the same every time. */
export function seeded(seed: number): Random {
  let s = seed % 2147483647 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

export function noiseBuffer(ctx: BaseAudioContext, seconds = 3): AudioBuffer {
  const buffer = ctx.createBuffer(2, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  for (let ch = 0; ch < 2; ch += 1) {
    const random = seeded(1234 + ch * 77);
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < data.length; i += 1) data[i] = random() * 2 - 1;
  }
  return buffer;
}

function loop(ctx: BaseAudioContext, noise: AudioBuffer): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  return src;
}

function filter(ctx: BaseAudioContext, type: BiquadFilterType, frequency: number, q = 0.7): BiquadFilterNode {
  const node = ctx.createBiquadFilter();
  node.type = type;
  node.frequency.value = frequency;
  node.Q.value = q;
  return node;
}

export interface CrowdBed {
  /** Schedule the crowd's loudness (0 to 1) for a moment on the audio clock. */
  set(level: number, at: number, ease?: number): void;
}

/**
 * Hundreds of voices at once: a low murmur that is always there, and an open
 * "aah" roar that takes over and brightens as the crowd gets excited.
 */
export function crowdBed(ctx: BaseAudioContext, noise: AudioBuffer, out: AudioNode): CrowdBed {
  const murmur = ctx.createGain();
  murmur.gain.value = 0;
  loopInto(filter(ctx, "bandpass", 420, 0.6), murmur, 1.4);

  const roar = ctx.createGain();
  roar.gain.value = 0;
  // Formants of an open vowel, each drifting on its own so it never sits still.
  [
    [640, 1.6, 1.0, 0.31],
    [1150, 2.2, 0.8, 0.47],
    [2500, 1.8, 0.35, 0.73],
  ].forEach(([frequency, q, gain, drift]) => {
    const band = filter(ctx, "bandpass", frequency!, q!);
    const wander = ctx.createOscillator();
    wander.frequency.value = drift!;
    const depth = ctx.createGain();
    depth.gain.value = frequency! * 0.09;
    wander.connect(depth).connect(band.frequency);
    wander.start(0);
    loopInto(band, roar, gain!);
  });
  const bright = filter(ctx, "lowpass", 1400, 0.4);
  roar.connect(bright).connect(out);
  murmur.connect(out);

  function loopInto(band: BiquadFilterNode, to: AudioNode, level: number) {
    const src = loop(ctx, noise);
    const gain = ctx.createGain();
    gain.gain.value = level;
    src.connect(band).connect(gain).connect(to);
    src.start(0, (band.frequency.value % 97) / 40);
  }

  return {
    set(level, at, ease = 0.12) {
      murmur.gain.setTargetAtTime(level <= 0 ? 0 : 0.11 + 0.08 * level, at, ease);
      roar.gain.setTargetAtTime(0.85 * level ** 1.7, at, ease);
      bright.frequency.setTargetAtTime(1200 + 5200 * level, at, ease);
    },
  };
}

/** People near the microphone shouting "woo!" when something happens. */
export function shouts(ctx: BaseAudioContext, out: AudioNode, at: number, random: Random, level: number): void {
  const voices = 4 + Math.round(level * 6);
  for (let i = 0; i < voices; i += 1) {
    const start = at + random() * 0.55;
    const length = 0.45 + random() * 0.7;
    const pitch = 260 + random() * 420;
    const voice = ctx.createOscillator();
    voice.type = "sawtooth";
    voice.frequency.setValueAtTime(pitch * 0.82, start);
    voice.frequency.linearRampToValueAtTime(pitch * 1.25, start + length * 0.35);
    voice.frequency.linearRampToValueAtTime(pitch * 0.9, start + length);
    const throat = filter(ctx, "bandpass", 650 + random() * 300, 3);
    const mouth = filter(ctx, "lowpass", 2400, 0.5);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(0.045 * (0.5 + level) * (0.5 + random()), start + 0.07);
    env.gain.setTargetAtTime(0, start + length * 0.55, length * 0.16);
    const pan = ctx.createStereoPanner();
    pan.pan.value = random() * 1.7 - 0.85;
    voice.connect(throat).connect(mouth).connect(env).connect(pan).connect(out);
    voice.start(start);
    voice.stop(start + length * 1.6);
  }
}

/** A coach's two-finger whistle. */
export function whistle(ctx: BaseAudioContext, out: AudioNode, at: number, random: Random, level: number): void {
  const osc = ctx.createOscillator();
  const f = 2100 + random() * 500;
  osc.frequency.setValueAtTime(f, at);
  osc.frequency.linearRampToValueAtTime(f * 1.35, at + 0.16);
  osc.frequency.linearRampToValueAtTime(f * 0.95, at + 0.42);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(0.035 * level, at + 0.03);
  env.gain.setTargetAtTime(0, at + 0.32, 0.05);
  const pan = ctx.createStereoPanner();
  pan.pan.value = random() * 1.6 - 0.8;
  osc.connect(env).connect(pan).connect(out);
  osc.start(at);
  osc.stop(at + 0.7);
}

export function startBeep(ctx: BaseAudioContext, out: AudioNode, at: number): void {
  const beep = ctx.createOscillator();
  beep.type = "square";
  beep.frequency.value = 880;
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(0.22, at + 0.01);
  env.gain.setValueAtTime(0.22, at + 0.42);
  env.gain.linearRampToValueAtTime(0, at + 0.46);
  beep.connect(filter(ctx, "lowpass", 2600)).connect(env).connect(out);
  beep.start(at);
  beep.stop(at + 0.5);
}

export function splash(
  ctx: BaseAudioContext, noise: AudioBuffer, out: AudioNode, at: number, random: Random, level: number, length = 0.6
): void {
  const src = loop(ctx, noise);
  const soft = filter(ctx, "lowpass", 6000);
  soft.frequency.setValueAtTime(6000, at);
  soft.frequency.exponentialRampToValueAtTime(900, at + length);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(level, at + 0.02);
  env.gain.exponentialRampToValueAtTime(0.001, at + length);
  src.connect(filter(ctx, "highpass", 500)).connect(soft).connect(env).connect(out);
  src.start(at, random() * 1.5);
  src.stop(at + length + 0.05);
}

/** Keeps a roar from clipping. */
export function limiter(ctx: BaseAudioContext): DynamicsCompressorNode {
  const node = ctx.createDynamicsCompressor();
  node.threshold.value = -14;
  node.ratio.value = 4;
  node.attack.value = 0.004;
  node.release.value = 0.2;
  return node;
}
