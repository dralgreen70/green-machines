import assert from "node:assert/strict";
import { test } from "node:test";
import { createDemoHeat } from "./demo";
import { prepareBroadcast } from "./render/broadcast";
import { FLASH_SECONDS, finishFlash, raceDrama } from "./render/drama";
import { broadcastShot, finishPush } from "./render3d/cameras";
import type { RaceModel } from "./types";

function race(gap: number): RaceModel {
  const model = { ...createDemoHeat(), revealFullNames: false, watermark: { enabled: true, text: "LaneReel" } } as RaceModel;
  const swum = model.lanes.filter((l) => l.timeInSeconds != null).sort((a, b) => a.timeInSeconds! - b.timeInSeconds!);
  swum[1]!.timeInSeconds = swum[0]!.timeInSeconds! + gap;
  return model;
}

const at = (gap: number, fromTouch: number) => {
  const b = prepareBroadcast(race(gap), 1);
  const t = b.finishes[0]!.time + fromTouch;
  return broadcastShot(b, t, b.timeline.videoTimeAt(t));
};

test("the finish camera leans in through the slow motion and back out, without jumps", () => {
  const slow = { from: 47.8, to: 49.35 };
  let last = 0;
  let peak = 0;
  for (let t = 47; t < 51; t += 1 / 120) {
    const push = finishPush(slow, t);
    assert.ok(Math.abs(push - last) < 0.03, `jump at ${t}`);
    peak = Math.max(peak, push);
    last = push;
  }
  assert.equal(finishPush(slow, 47.8), 0);
  assert.ok(peak > 0.99);
  assert.equal(last, 0);
  assert.equal(finishPush(null, 48), 0);
  const [before, during] = [at(0.6, -1.12), at(0.6, -0.1)];
  assert.ok(before.fov - during.fov >= 6 && before.fov - during.fov <= 8);
});

test("only a finish too close to call goes underwater", () => {
  assert.ok(at(0.12, -0.1).position[1] < 0);
  assert.ok(at(0.12, 0.1).position[1] < 0);
  assert.ok(at(0.12, -0.6).position[1] > 0);
  assert.ok(at(0.12, 0.3).position[1] > 0);
  assert.ok(at(0.6, -0.1).position[1] > 0);
  assert.deepEqual(at(0.12, 0.05), at(0.12, 0.05));
});

test("the first touch lights the finish wall, briefly", () => {
  const model = race(0.12);
  const win = raceDrama(model).finishes[0]!;
  assert.equal(finishFlash(model, win - 0.01), null);
  const flash = finishFlash(model, win + 0.1);
  assert.equal(flash?.end, 0); // 100 yards ends at the blocks.
  assert.equal(flash?.laneIndex, raceDrama(model).winner);
  assert.equal(finishFlash(model, win + FLASH_SECONDS), null);
});
