import { strokeForLength } from "../events";
import type { ProjectedSwimmer } from "../project";
import { hash01, strokeLength, underwaterDistance } from "../render/pose";
import { clamp, ENTRY_SECONDS, entryX, paceOf, smooth } from "./motion";

/** Receives sprites: floating foam, flying drops, and bubbles. */
export interface EffectSink {
  /** Flat foam on the surface: position, size, strength, stretch along the pool. */
  foam(x: number, z: number, size: number, alpha: number, stretch?: number): void;
  /** Anything in the air or underwater. */
  drop(x: number, y: number, z: number, size: number, alpha: number, vx?: number, vy?: number, vz?: number): void;
  /** A soft puff of aerated water. */
  mist(x: number, y: number, z: number, size: number, alpha: number, seed: number): void;
  /** A ring of waves spreading from a splash. */
  ring(x: number, z: number, age: number, strength: number): void;
}

const G = 9.8;

/**
 * Whitewater for one swimmer. Every sprite is a function of where the swimmer
 * has been and the race clock, so foam stays put in the water behind them and
 * rewinding the race rewinds the splash.
 */
export function swimmerEffects(s: ProjectedSwimmer, L: number, laneZ: number, bodyX: number, sink: EffectSink): void {
  const { progress } = s;
  const lane = s.laneIndex;
  const t = progress.elapsed;
  const pace = paceOf(s);
  const total = progress.totalDistance;
  const lengths = Math.max(1, Math.round(total / L));
  const rest = Math.max(0, t - s.finalTime);
  const dist = progress.distance;
  const worldAt = (d: number) => {
    const i = Math.min(lengths - 1, Math.floor(d / L));
    const a = d - i * L;
    return { a, x: i % 2 === 0 ? a : L - a, dir: i % 2 === 0 ? 1 : -1, stroke: strokeForLength(s.stroke, i, lengths) };
  };
  const inPool = (x: number) => x > 0.05 && x < L - 0.05;

  const burst = (
    seed: number, age: number, x: number, z: number, count: number,
    up: number, out: number, forward: number, size: number, alpha = 0.9
  ) => {
    if (age < 0 || age > 1.4) return;
    for (let i = 0; i < count * 2.6; i += 1) {
      const h1 = hash01(i, seed, lane + 1);
      const h2 = hash01(i, seed, lane + 101);
      const h3 = hash01(i, seed, lane + 201);
      const vy = up * (0.35 + 0.75 * h1);
      const y = 0.02 + vy * age - 0.5 * G * age * age;
      if (y < 0) continue;
      const angle = h2 * Math.PI * 2;
      const spread = out * (0.25 + 0.75 * h3);
      const vx = Math.cos(angle) * spread + forward;
      const vz = Math.sin(angle) * spread;
      const px = x + vx * age;
      if (!inPool(px)) continue;
      const life = (2 * vy) / G;
      // Mostly fine spray with a few heavy drops, like real splash.
      const big = h2 * 7 - Math.floor(h2 * 7);
      sink.drop(px, y, z + vz * age, size * (0.2 + 0.7 * big ** 3), alpha * (1 - 0.6 * (age / life)), vx, vy - G * age, vz);
    }
    for (let i = 0; i < Math.ceil(count / 9); i += 1) {
      const h1 = hash01(i, seed, lane + 301);
      const h2 = hash01(i, seed, lane + 401);
      const vy = up * (0.25 + 0.5 * h1);
      const fade = 1 - age / (0.32 + 0.3 * h2);
      if (fade <= 0) continue;
      const y = Math.max(0, vy * age - 0.5 * G * age * age);
      const px = x + ((h2 - 0.5) * out + forward) * age;
      if (inPool(px)) sink.mist(px, y + 0.03, z + (hash01(i, seed, lane + 501) - 0.5) * out * (0.15 + age), size * (2.6 + 3 * h1) + age * 0.35, (up > 3 ? 0.34 : 0.62) * alpha * fade * smooth(age / 0.06), h1 * 40 + i);
    }
  };

  /* Trail of kicked-up foam, laid down where the feet were. */
  const feet = dist - 1.45;
  const life = 3.4;
  const step = 0.17;
  for (let g = Math.floor(feet / step); g > (feet - life * pace) / step; g -= 1) {
    const d = g * step;
    if (d < 0) break;
    const at = worldAt(d);
    const uw = underwaterDistance(at.stroke);
    if (at.a < uw - 1.7 || !inPool(at.x)) continue;
    const age = (feet - d) / pace + rest;
    const k = age / life;
    if (k > 1) continue;
    const strength = at.stroke === "breaststroke" ? 0.42 : at.stroke === "butterfly" ? 0.7 : 0.95;
    const jitter = (hash01(g, lane, 31) - 0.5) * 0.46;
    const fresh = Math.exp(-age * 1.9);
    sink.foam(at.x, laneZ + jitter * (0.5 + k), 0.62 + 0.95 * k, strength * (0.62 + 0.38 * hash01(g, lane, 33)) * (0.8 * fresh + 0.34 * (1 - k)), 1.5);
    // Smaller clumps torn loose from the trail, so its edges are ragged.
    if (k < 0.7) {
      const h = hash01(g, lane, 35);
      sink.foam(at.x + (h - 0.5) * 0.3, laneZ + (hash01(g, lane, 36) - 0.5) * (0.7 + age * 0.35), 0.2 + 0.24 * h, strength * (0.85 * fresh + 0.3 * (1 - k)) * (0.5 + 0.5 * h), 1.2);
    }
    // Two thin arms of wake opening outward.
    if (g % 2 === 0) {
      const w = 0.26 + age * 0.36;
      if (w < 1.1)
        for (const side of [-1, 1]) sink.foam(at.x + at.dir * 0.8, laneZ + side * w, 0.42, 0.42 * strength * (1 - w / 1.15), 2.4);
    }
  }

  const here = worldAt(Math.min(dist, total - 0.001));
  const uwHere = underwaterDistance(here.stroke);
  const swimming = !progress.finished && here.a > uwHere - 0.5;

  /* Kick spray. */
  if (swimming && here.stroke !== "breaststroke") {
    const fine = 0.055;
    const from = Math.floor(feet / fine);
    for (let g = from; g > from - 22; g -= 1) {
      const at = worldAt(Math.max(0, g * fine));
      if (at.a < uwHere - 1.6 || g < 0) break;
      const age = (feet - g * fine) / pace;
      // Butterfly spray comes in two pulses, on the kicks.
      const pulse = here.stroke === "butterfly" ? Math.max(0, Math.sin(((g * fine) / strokeLength("butterfly")) * Math.PI * 4 + 1)) ** 2 : 1;
      if (pulse < 0.12) continue;
      burst(g, age, at.x, laneZ, here.stroke === "butterfly" ? 9 : 6, 2.1 * (0.45 + 0.7 * pulse), 0.75, at.dir * 0.5, 0.062, 0.9);
    }
  }

  /* Hands going in. */
  if (swimming || progress.finished) {
    const cycle = strokeLength(here.stroke);
    const single = here.stroke === "freestyle" || here.stroke === "backstroke";
    const every = single ? cycle / 2 : cycle;
    const n = Math.floor(dist / every);
    for (let e = n; e > n - 4 && e > 0; e -= 1) {
      const at = worldAt(e * every);
      if (at.a < uwHere + 0.2 || at.a > L - 1.4 || at.stroke === "breaststroke") continue;
      const age = (dist - e * every) / pace + rest;
      if (age > 1.5) continue;
      const hx = at.x + at.dir * 0.42;
      const right = at.dir * (at.stroke === "backstroke" ? -1 : 1);
      const sides = single ? [e % 2 === 0 ? right : -right] : [-1, 1];
      for (const side of sides) {
        const z = laneZ + side * (single ? 0.19 : 0.24);
        burst(e * 7 + side, age, hx, z, single ? 26 : 40, single ? 1.6 : 2.2, 0.8, at.dir * 0.8, 0.05);
        sink.foam(hx, z, 0.4 + age * 0.6, 0.95 * Math.exp(-age * 1.9));
        // Froth the hand drags back from the entry.
        for (let j = 0; j < 3; j += 1) {
          const h = hash01(e, j, lane + 61);
          sink.foam(hx - at.dir * (0.12 + j * 0.16) * smooth(age / 0.35), z + (h - 0.5) * 0.3, 0.22 + 0.2 * h + age * 0.3, 0.8 * Math.exp(-age * 2.4));
        }
      }
    }
    // Water piling up in front of the head and shoulders.
    if (!progress.finished) {
      sink.foam(here.x + here.dir * 0.02, laneZ, 0.75, here.stroke === "breaststroke" ? 0.45 : 0.7, 0.7);
      for (const side of [-1, 1]) sink.foam(here.x - here.dir * 0.6, laneZ + side * 0.24, 0.42, 0.62, 2.6);
      sink.foam(here.x - here.dir * 1.5, laneZ, 0.85, here.stroke === "breaststroke" ? 0.4 : 0.85, 1.3);
      if (here.stroke === "breaststroke" || here.stroke === "butterfly") {
        const p = (dist / cycle) % 1;
        const lift = here.stroke === "breaststroke" ? smooth((p - 0.4) / 0.08) * (1 - smooth((p - 0.55) / 0.2)) : 0;
        if (lift > 0) sink.foam(here.x + here.dir * 0.25, laneZ, 0.8, 0.6 * lift);
      }
    }
  }

  /* Dive entry: a hole, a crown of spray, then boiling water. */
  const first = strokeForLength(s.stroke, 0, lengths);
  const entry = first === "backstroke" ? 1.9 : entryX(pace) + 0.1;
  const since = t - ENTRY_SECONDS + (first === "backstroke" ? 0.1 : 0);
  if (since > 0 && since < 4) {
    sink.ring(entry, laneZ, since, 1);
    burst(901, since, entry, laneZ, 170, 3.8, 1.05, 0.9, 0.085);
    burst(902, since - 0.16, entry + 0.35, laneZ, 110, 2.7, 0.8, 0.8, 0.07);
    burst(903, since - 0.3, entry + 0.1, laneZ, 70, 3.4, 0.4, 0.3, 0.08);
    for (let i = 0; i < 9; i += 1) {
      const a = hash01(i, lane, 51) * Math.PI * 2;
      const w = (0.1 + 0.28 * Math.sqrt(since)) * hash01(i, lane, 52);
      sink.foam(entry + 0.15 + Math.cos(a) * w * 1.7, laneZ + Math.sin(a) * w * 1.5, 0.65 + 0.5 * Math.sqrt(since), 0.95 * smooth(since / 0.4) * Math.exp(-since * 0.95));
    }
  }

  /* Turns: heels slap the water, and the wall throws it back. */
  for (let i = 1; i < lengths; i += 1) {
    const at = i * L;
    if (dist < at - 1 || dist > at + 7 * 1.2) continue;
    const wall = i % 2 === 1 ? L : 0;
    const back = i % 2 === 1 ? -1 : 1;
    const age = (dist - (at - 0.55)) / pace;
    if (age < 0) continue;
    sink.ring(wall + back * 0.6, laneZ, age, 0.8);
    burst(700 + i, age, wall + back * 0.7, laneZ, 90, 2.9, 1.0, back * 0.6, 0.072);
    for (let j = 0; j < 14; j += 1) {
      const h = hash01(j, lane, 700 + i);
      const reach = 0.25 + h * (0.9 + 0.5 * smooth(age / 1.2));
      sink.foam(wall + back * reach, laneZ + (hash01(j, lane, 71) - 0.5) * (0.9 + age * 0.3), (j % 2 ? 0.34 : 0.62) + age * 0.25, 0.95 * Math.exp(-age * (0.7 + 0.5 * h)));
    }
  }

  /* The touch. */
  if (progress.finished && rest < 4) {
    const wall = here.dir === 1 ? L : 0;
    sink.ring(wall - here.dir * 0.3, laneZ, rest, 0.6);
    burst(800, rest, wall - here.dir * 0.3, laneZ, 80, 2.4, 0.9, -here.dir * 0.5, 0.065);
    for (let j = 0; j < 8; j += 1)
      sink.foam(wall - here.dir * (0.2 + hash01(j, lane, 81) * 1.2), laneZ + (hash01(j, lane, 82) - 0.5) * 1, 0.65 + rest * 0.25, 0.9 * Math.exp(-rest * 0.8));
  }

  /* Bubbles: from the dive, the push-off, the kicks, and the hands. */
  const under = !progress.finished && here.a < uwHere;
  const born = under ? 0.95 : 0.7;
  const spacing = 0.05;
  const g0 = Math.floor((under ? bodyX * here.dir + (here.dir === 1 ? 0 : L) : here.a - 0.3) / spacing);
  for (let g = g0; g > g0 - 46; g -= 1) {
    const a = g * spacing;
    const x = here.dir === 1 ? a : L - a;
    if (!inPool(x) || (progress.lengthIndex === 0 && a < entry)) continue;
    const age = ((g0 - g) * spacing) / pace + rest;
    if (progress.finished || age > 1.5) break;
    // Bubbles come off in gusts, and the big ones rise fastest and wobble.
    const gust = 0.35 + 0.65 * hash01(Math.floor(g / 5), lane, 17);
    for (let i = 0; i < Math.round((under ? 22 : 16) * gust); i += 1) {
      const h = hash01(g, i, lane + 11);
      const big = h ** 9;
      const y = (under ? -0.62 : -0.34) + (hash01(g, i, lane + 12) - 0.5) * 0.34 + age * (0.2 + 0.5 * big);
      if (y > -0.03) continue;
      const wobble = Math.sin(age * 9 + h * 40) * 0.025 * age;
      sink.drop(
        x + (hash01(g, i, lane + 14) - 0.5) * 0.12 + wobble,
        y,
        laneZ + (hash01(g, i, lane + 13) - 0.5) * (0.24 + age * 0.34) + wobble,
        0.005 + 0.026 * big + 0.007 * h,
        born * (1 - clamp(age / 1.5)) * (0.55 + 0.45 * h)
      );
    }
  }
}
