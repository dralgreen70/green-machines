import assert from "node:assert/strict";
import { test } from "node:test";
import { createDemoHeat } from "./demo";
import { projectRace } from "./project";
import { waterContact } from "./render3d/contact";
import { LANES, skinTone } from "./render3d/layout";
import { bodyPose } from "./render3d/motion";
import { SwimmerRig } from "./render3d/swimmerRig";
import type { RaceModel } from "./types";

const model = { ...createDemoHeat(), revealFullNames: false, watermark: { enabled: true, text: "LaneReel" } } as RaceModel;
const pool = { uTime: { value: 0 }, uPoolLength: { value: 25 }, uCrowd: { value: null as never } };

function contact(t: number, rig = new SwimmerRig(pool, false)) {
  const s = projectRace(model, t).swimmers.find((one) => !one.ghost)!;
  const pose = bodyPose(s, 25);
  rig.apply(pose, 0);
  const foam: number[][] = [];
  const drops: number[][] = [];
  const nothing = () => {};
  waterContact(rig, pose, s.laneIndex, t, Math.max(0, t - s.finalTime), {
    foam: (...a) => foam.push(a as number[]), drop: (...a) => drops.push(a as number[]), mist: nothing, ring: nothing,
  });
  return { foam, drops, pose };
}

test("the waterline and dripping arms repeat exactly, whatever was drawn before", () => {
  const rig = new SwimmerRig(pool, false);
  const first = contact(9.95, rig);
  contact(31, rig);
  assert.deepEqual(contact(9.95, rig), first);
  assert.ok(first.foam.length > 8 && first.foam.length < 90, `${first.foam.length}`);
  for (const [, y] of first.drops) assert.ok(y! > 0);
});

test("no waterline while underwater or after the finish", () => {
  assert.equal(contact(2.2).foam.length, 0);
  assert.equal(contact(60).foam.length, 0);
});

test("hands press on the water and relax over it", () => {
  const grips = Array.from({ length: 60 }, (_, i) => contact(9 + i * 0.03).pose.arms[0].grip ?? 0);
  assert.ok(Math.max(...grips) > 0.8 && Math.min(...grips) < -0.8);
  assert.ok(grips.every((g) => Math.abs(g) <= 1.01));
});

test("each lane has its own skin tone, fixed by lane number", () => {
  const tones = Array.from({ length: LANES }, (_, i) => skinTone(i));
  assert.equal(new Set(tones).size, LANES);
  assert.equal(skinTone(3), skinTone(3));
});
