import assert from "node:assert/strict";
import { test } from "node:test";
import { createDemoHeat } from "./demo";
import { projectRace } from "./project";
import type { RaceModel } from "./types";
import { raceCenter, studioShot } from "./render3d/cameras";
import { defaultQuality, frameQuality, realReflections } from "./render3d/quality";

test("phones and small computers start on Standard", () => {
  assert.equal(defaultQuality({ touch: true, cores: 8, memory: 8 }), "standard");
  assert.equal(defaultQuality({ touch: false, cores: 4, memory: 8 }), "standard");
  assert.equal(defaultQuality({ touch: false, cores: 8, memory: 4 }), "standard");
  assert.equal(defaultQuality({ touch: false, cores: 10 }), "cinematic");
});

test("phones never export in Cinematic", () => {
  assert.equal(frameQuality("cinematic", false, true), "standard");
  assert.equal(frameQuality("cinematic", true, true), "cinematic");
  assert.equal(frameQuality("cinematic", false, false), "cinematic");
});

const model = { ...createDemoHeat(), revealFullNames: false, watermark: { enabled: true, text: "LaneReel" } } as RaceModel;

test("the camera glides through starts and turns, and repeats exactly", () => {
  let last = raceCenter(model, 0, 25);
  let speed = 0;
  for (let t = 1 / 30; t < 40; t += 1 / 30) {
    const x = raceCenter(model, t, 25);
    const next = (x - last) * 30;
    assert.ok(Math.abs(next) < 6, `${next} m/s at ${t}`);
    assert.ok(Math.abs(next - speed) < 1.2, `jerk at ${t}: ${next - speed}`);
    last = x;
    speed = next;
  }
  assert.equal(raceCenter(model, 12.3, 25), raceCenter(model, 12.3, 25));
});

test("the underwater camera doesn't jump at a turn", () => {
  let last: number | null = null;
  for (let t = 5; t < 40; t += 1 / 30) {
    const shot = studioShot("underwater", model, projectRace(model, t).swimmers, t, 25, 1.6, 3);
    if (last != null) assert.ok(Math.abs(shot.position[0] - last) < 0.25, `moved ${shot.position[0] - last} m at ${t}`);
    last = shot.position[0];
  }
});

test("phones and struggling computers keep the painted water reflection", () => {
  assert.equal(realReflections("standard", true, false), false);
  assert.equal(realReflections("standard", false, true), false);
  assert.equal(realReflections("standard", false, false), true);
  assert.equal(realReflections("cinematic", true, true), true);
});
