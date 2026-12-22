import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeShare, type ShareSetup } from "../race/share";
import { progressFor } from "./profile";
import { meetsFor, type RecapTime } from "./recap";

const swim = (id: number, eventName: string, course: string, timeInSeconds: number, date: string): RecapTime => ({
  id, eventName, course, timeInSeconds, date: `${date}T00:00:00.000Z`, meetName: `Meet ${date}`, splits: [],
});
const times = [
  swim(1, "50 FR SCY", "SCY", 32, "2025-01-10"),
  swim(2, "50 FR SCY", "SCY", 30.5, "2025-06-10"),
  swim(3, "50 FR SCY", "SCY", 29.4, "2026-01-10"),
  swim(4, "50 FR SCY", "SCY", 29.9, "2026-06-10"),
  swim(5, "50 FR LCM", "LCM", 33, "2026-07-10"),
];
const progress = progressFor({ id: 1, firstName: "Avery", lastName: "T" }, meetsFor(times));

test("bests are per event and course", () => {
  assert.deepEqual(progress.map((p) => [p.title, p.best.timeInSeconds]), [["50 Yard Freestyle", 29.4], ["50 Meter Freestyle", 33]]);
  assert.deepEqual(progress[0]!.swims.map((s) => s.id), [1, 2, 3, 4]);
  assert.equal(progress[0]!.improved, 2.6);
});

test("the race link puts the best swim against the one it beat", () => {
  const share = decodeShare(new URL(progress[0]!.raceHref!, "https://x.test").searchParams.get("r")!) as ShareSetup;
  assert.equal(share.lanes[0]!.time, 29.4);
  assert.equal(share.ghosts[0]!.time, 30.5);
  assert.equal(progress[1]!.raceHref, null);
});
