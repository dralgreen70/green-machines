import * as THREE from "three";
import { hash01 } from "../render/pose";
import type { EffectSink } from "./effects";
import { clamp, smooth, type BodyPose } from "./motion";
import type { BoneName, SwimmerRig } from "./swimmerRig";

/** The body as rounded parts, for finding where it breaks the surface: [joint, toward, share, radius]. */
const PARTS: Array<[BoneName, BoneName | undefined, number, number]> = [
  ["head", undefined, 0, 0.105],
  ["chest", "neck", 0.55, 0.15],
  ["chest", undefined, 0, 0.15],
  ["pelvis", undefined, 0, 0.145],
  ["thighR", "shinR", 0.35, 0.085],
  ["thighL", "shinL", 0.35, 0.085],
  ["armR", "foreR", 0.35, 0.06],
  ["armL", "foreL", 0.35, 0.06],
  ["foreR", "handR", 0.35, 0.045],
  ["foreL", "handL", 0.35, 0.045],
];
const AROUND = 9;
const parts = PARTS.map(() => ({ x: 0, z: 0, r: 0 }));
const at = new THREE.Vector3();

/**
 * Where skin meets water: a thin broken line of foam around everything that
 * pokes through the surface, and drops falling from the arms as they swing
 * over. Worked out from the pose alone, so it repeats exactly.
 */
export function waterContact(rig: SwimmerRig, pose: BodyPose, lane: number, elapsed: number, done: number, sink: EffectSink): void {
  const shown = smooth(pose.stroking) * (1 - smooth(done / 0.8));
  if (shown < 0.02) return;

  PARTS.forEach(([joint, toward, share, radius], i) => {
    rig.joint(joint, at, toward, share);
    const part = parts[i]!;
    part.x = at.x;
    part.z = at.z;
    // How wide this part is where the surface cuts it; 0 if it's all above or below.
    part.r = Math.sqrt(Math.max(0, radius * radius - at.y * at.y));
  });
  parts.forEach((part, i) => {
    if (part.r < 0.02) return;
    for (let k = 0; k < AROUND; k += 1) {
      const angle = ((k + hash01(i, lane, 91)) / AROUND) * Math.PI * 2;
      const r = part.r + 0.012;
      const x = part.x + Math.cos(angle) * r;
      const z = part.z + Math.sin(angle) * r;
      // Only the outline of the whole body, not circles inside it.
      if (parts.some((other, j) => j !== i && other.r > 0 && Math.hypot(x - other.x, z - other.z) < other.r)) continue;
      // It thins and thickens as the water laps.
      const lap = 0.6 + 0.4 * Math.sin(elapsed * 7 + k * 2.4 + i * 1.7 + lane);
      sink.foam(x, z, 0.085 + 0.05 * hash01(i, k, lane + 92), 0.8 * lap * shown, 1.4);
    }
  });

  /* Drops running off a recovering arm. */
  for (const [side, hand, fore, arm] of [[0, "handR", "foreR", "armR"], [1, "handL", "foreL", "armL"]] as const) {
    rig.joint(hand, at);
    const high = clamp((at.y - 0.04) / 0.12);
    if (high <= 0) continue;
    for (let k = 0; k < 9; k += 1) {
      const turn = elapsed * 3.4 + hash01(k, side, lane + 93);
      const age = (turn - Math.floor(turn)) * 0.3;
      const seed = Math.floor(turn) * 9 + k;
      const share = hash01(seed, side, lane + 94);
      if (share < 0.62) rig.joint(hand, at, fore, share / 0.62);
      else rig.joint(fore, at, arm, (share - 0.62) / 0.38);
      const y = at.y - 0.035 - 4.9 * age * age;
      if (y < 0.01) continue;
      sink.drop(at.x - pose.heading * age * 0.5, y, at.z, 0.007 + 0.008 * hash01(seed, side, lane + 95), 0.85 * high * shown, 0, -9.8 * age, 0);
    }
  }
}
