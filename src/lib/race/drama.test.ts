import assert from "node:assert/strict";
import { test } from "node:test";
import { createDemoHeat, DEMO_STAR } from "./demo";
import { projectRace } from "./project";
import { studioShot } from "./render3d/cameras";
import { raceDrama } from "./render/drama";
import type { RaceModel } from "./types";

const model: RaceModel = { ...createDemoHeat(), revealFullNames: false, watermark: { enabled: false, text: "" } };
const drama = raceDrama(model);

test("the demo race has clear lead changes out of the turns", () => {
  assert.equal(drama.leadChanges.length, 3);
  for (const change of drama.leadChanges) {
    // Side by side, so the camera can hold both swimmers.
    assert.equal(Math.abs(change.laneIndex - change.overLane), 1);
    // Clear water a few seconds either side of each pass.
    const gap = (t: number) => {
      const p = projectRace(model, t).swimmers.filter((s) => !s.ghost);
      const d = (lane: number) => p.find((s) => s.laneIndex === lane)!.progress.distance;
      return d(change.laneIndex) - d(change.overLane);
    };
    assert.ok(gap(change.time - 2.5) < -0.12, `${change.name} before: ${gap(change.time - 2.5)}`);
    assert.ok(gap(change.time + 3) > 0.18, `${change.name} after: ${gap(change.time + 3)}`);
  }
  const end = projectRace(model, 60).standings;
  assert.equal(end[0]!.laneIndex, DEMO_STAR);
  assert.ok(end.at(-1)!.timeInSeconds - end[0]!.timeInSeconds > 1.5);
  assert.notEqual(projectRace(model, 40).standings[0]!.laneIndex, DEMO_STAR);
});

test("the camera pushes in on a pass, smoothly, and comes back", () => {
  const shot = (t: number) => studioShot("tv", model, projectRace(model, t).swimmers, t, 25, 1.68, 3);
  const distance = (t: number) => Math.hypot(...shot(t).position.map((v, i) => v - shot(t).target[i]!));
  for (const { time } of drama.leadChanges) assert.ok(distance(time) < distance(time - 3) * 0.65);
  assert.ok(distance(35) > 13);
  let last = shot(1).position;
  for (let t = 1 + 1 / 60; t < 48; t += 1 / 60) {
    const now = shot(t).position;
    const step = Math.hypot(...now.map((v, i) => v - last[i]!));
    assert.ok(step < 0.3, `${step.toFixed(2)} m in one frame at ${t.toFixed(2)}`);
    last = now;
  }
});

test("the crowd gets louder at a lead change and loudest at the finish", () => {
  for (const { time: at } of drama.leadChanges) {
    assert.ok(drama.excitement(at + 0.4) > drama.excitement(at - 0.05), `at ${at}`);
  }
  const win = drama.finishes[0]!;
  const peak = Math.max(...Array.from({ length: 480 }, (_, i) => drama.excitement(i / 10)));
  assert.ok(drama.excitement(win) >= peak);
  assert.ok(drama.excitement(win - 1) > drama.excitement(15) + 0.3);
  for (let t = -1; t < 70; t += 0.1) {
    const e = drama.excitement(t);
    assert.ok(e >= 0 && e <= 1);
  }
});

test("a runaway race stays calmer, and an empty pool is silent", () => {
  const runaway: RaceModel = { ...model, lanes: model.lanes.map((l, i) => (i === DEMO_STAR ? { ...l, timeInSeconds: 40, splits: [] } : l)) };
  const calm = raceDrama(runaway);
  assert.equal(calm.leadChanges.length, 0);
  assert.ok(calm.excitement(30) < drama.excitement(36));
  const empty = raceDrama({ ...model, lanes: model.lanes.map((l) => ({ ...l, timeInSeconds: null })) });
  assert.equal(empty.excitement(5), 0);
});
