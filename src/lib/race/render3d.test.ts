import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bodyPose, curve, HEAD_X, REACH } from "./render3d/motion";
import { swimmerEffects } from "./render3d/effects";
import type { ProjectedSwimmer } from "./project";
import { progressAt } from "./timing";
import type { Stroke } from "./types";

const STROKES: Stroke[] = ["freestyle", "backstroke", "breaststroke", "butterfly", "im"];

function swimmer(stroke: Stroke, time: number, lengths: number, at: number, L = 25): ProjectedSwimmer {
  const clock = { timeInSeconds: time, lengths, splits: [], poolLength: L };
  return { laneIndex: 3, color: "#22d3ee", name: "Ava", stroke, progress: progressAt(clock, at, stroke), ghost: false, finalTime: time };
}

const numbers = (value: unknown): number[] =>
  typeof value === "number" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(numbers) : [];

describe("3D swimmer motion", () => {
  for (const stroke of STROKES)
    for (const [time, lengths, L] of [[58, 4, 25], [130, 4, 25], [70, 2, 50], [16, 1, 25]] as const)
      it(`${stroke} ${lengths}x${L} in ${time}s stays finite, in the pool, and never jumps`, () => {
        let before = bodyPose(swimmer(stroke, time, lengths, 0, L), L).x;
        for (let t = 0; t <= time + 4; t += 1 / 60) {
          const pose = bodyPose(swimmer(stroke, time, lengths, t, L), L, { place: 1 });
          assert.ok(numbers(pose).every(Number.isFinite), `finite at ${t}`);
          assert.ok(pose.x > -0.8 && pose.x < L, `x ${pose.x} at ${t}`);
          assert.ok(Math.abs(pose.x - before) < 0.13, `moved ${pose.x - before} at ${t}`);
          before = pose.x;
        }
      });

  it("puts the fingertips on the wall exactly at the finish time", () => {
    for (const stroke of STROKES)
      for (const lengths of [1, 4]) {
        const pose = bodyPose(swimmer(stroke, 60, lengths, 59.9999), 25);
        const wall = lengths % 2 ? 25 : 0;
        assert.ok(Math.abs(Math.abs(wall - pose.x) - REACH) < 0.02, `${stroke} ${lengths}: ${pose.x}`);
      }
  });

  it("keeps the head at the race distance in open water", () => {
    const s = swimmer("freestyle", 60, 4, 10);
    assert.ok(Math.abs(bodyPose(s, 25).x + HEAD_X - s.progress.distance) < 0.01);
  });

  it("keeps whitewater inside the pool", () => {
    for (const stroke of STROKES)
      for (let t = 0; t < 64; t += 0.37) {
        const s = swimmer(stroke, 60, 4, t);
        swimmerEffects(s, 25, 8.75, bodyPose(s, 25).x, {
          foam: (x, z, size, alpha) => assert.ok([x, z, size, alpha].every(Number.isFinite) && x > -1.5 && x < 26.5),
          mist: (x, y, z, size, alpha) => assert.ok([x, y, z, size, alpha].every(Number.isFinite)),
          ring: (x, z, age) => assert.ok([x, z, age].every(Number.isFinite)),
          drop: (x, y, z, size, alpha) => assert.ok([x, y, z, size, alpha].every(Number.isFinite) && x > 0 && x < 25),
        });
      }
  });

  it("swims every later length with the same arms as the first", () => {
    // Regression: after a two-hand touch the arms stayed locked in streamline.
    for (const stroke of STROKES.filter((s) => s !== "im")) {
      const ranges = [0, 1, 2, 3].map((length) => {
        const reach = [0, 1].map(() => ({ x: [9, -9], z: [9, -9] }));
        for (let a = 7.5; a < 21; a += 0.05) {
          const pose = bodyPose(swimmer(stroke, 60, 4, ((length * 25 + a) / 100) * 60), 25);
          pose.arms.forEach((arm, i) => {
            reach[i]!.x = [Math.min(reach[i]!.x[0]!, arm.wrist[0]), Math.max(reach[i]!.x[1]!, arm.wrist[0])];
            reach[i]!.z = [Math.min(reach[i]!.z[0]!, arm.wrist[2]), Math.max(reach[i]!.z[1]!, arm.wrist[2])];
          });
        }
        return reach.flatMap((r) => [...r.x, ...r.z]);
      });
      for (const later of ranges.slice(1))
        later.forEach((v, i) => assert.ok(Math.abs(v - ranges[0]![i]!) < 0.03, `${stroke}: ${v} vs ${ranges[0]![i]}`));
    }
  });

  it("loops a stroke path without a seam", () => {
    const keys: Array<[number, ...number[]]> = [[0, 0], [0.5, 1]];
    assert.ok(Math.abs(curve(keys, 0.9999, true)[0]! - curve(keys, 0, true)[0]!) < 0.01);
  });
});
