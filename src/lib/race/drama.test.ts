import assert from "node:assert/strict";
import { test } from "node:test";
import { createDemoHeat, DEMO_STAR } from "./demo";
import { projectRace } from "./project";
import { raceDrama } from "./render/drama";
import type { RaceModel } from "./types";

const model: RaceModel = { ...createDemoHeat(), revealFullNames: false, watermark: { enabled: false, text: "" } };
const drama = raceDrama(model);

test("the demo race is a thriller: many lead changes, decided at the touch", () => {
  assert.ok(drama.leadChanges.length >= 5, `${drama.leadChanges.length} lead changes`);
  const end = projectRace(model, 60).standings;
  assert.equal(end[0]!.laneIndex, DEMO_STAR);
  assert.ok(end[1]!.timeInSeconds - end[0]!.timeInSeconds < 0.05);
  assert.ok(end.at(-1)!.timeInSeconds - end[0]!.timeInSeconds < 0.5);
  // The winner is still behind with ten seconds left, and leads before the wall.
  assert.notEqual(projectRace(model, 39).standings[0]!.laneIndex, DEMO_STAR);
  assert.ok(end[0]!.timeInSeconds - drama.leadChanges.at(-1)! < 5);
});

test("the crowd gets louder at a lead change and loudest at the finish", () => {
  for (const at of drama.leadChanges) {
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
