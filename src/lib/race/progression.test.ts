import assert from "node:assert/strict";
import { test } from "node:test";
import { isLaneLabel, pastSelfHeat, pickProgression, progressionEvents, seasonOf, type PastSwim } from "./progression";
import { projectRace } from "./project";
import { decodeShare, encodeShare, applyShareToLane, shareFromModel } from "./share";
import type { RaceModel } from "./types";

let id = 0;
const swim = (date: string, timeInSeconds: number, eventName = "100 FR SCY"): PastSwim => ({
  id: (id += 1), date: `${date}T12:00:00.000Z`, timeInSeconds, eventName, meetName: "Meet", course: eventName.slice(-3),
});
const labels = (swims: PastSwim[]) => pickProgression(swims).map((m) => `${m.label} ${m.swim.timeInSeconds}`);

test("shows each step down to the current best, oldest first", () => {
  assert.deepEqual(labels([swim("2026-03-01", 60.1), swim("2024-10-12", 66.2), swim("2025-06-20", 62.8), swim("2025-02-01", 67)]), [
    "Oct 2024 66.2", "Jun 2025 62.8", "Current PB 60.1",
  ]);
});

test("four at most: keeps the first and the current best, and spreads across seasons", () => {
  const picked = pickProgression([
    swim("2023-10-01", 75), swim("2023-11-01", 74.5), swim("2024-01-01", 74), swim("2024-11-01", 70),
    swim("2025-01-01", 69.5), swim("2025-10-01", 66), swim("2026-02-01", 65),
  ]);
  assert.equal(picked.length, 4);
  assert.equal(picked[0]!.swim.timeInSeconds, 75);
  assert.equal(picked[3]!.label, "Current PB");
  assert.ok(new Set(picked.map((p) => seasonOf(p.swim.date))).size === 3);
});

test("a slower recent swim never becomes the current best", () => {
  assert.deepEqual(labels([swim("2025-01-01", 60), swim("2026-01-01", 61)]), ["Current PB 60"]);
});

test("prelims and finals on one day are one step, and two in a month show the day", () => {
  assert.deepEqual(labels([swim("2025-03-01", 62), swim("2025-03-01", 61.5), swim("2025-03-15", 61), swim("2025-05-01", 60)]), [
    "Mar 1, 2025 61.5", "Mar 15, 2025 61", "Current PB 60",
  ]);
  assert.deepEqual(pickProgression([]), []);
  assert.deepEqual(pickProgression([swim("bad", 60)]), []);
});

test("events with one step are left out; courses never mix", () => {
  const events = progressionEvents([swim("2025-01-01", 60), swim("2025-02-01", 59), swim("2025-01-01", 70, "100 FR LCM"), swim("2025-01-01", 30, "50 FR SCY")]);
  assert.deepEqual(events.map((e) => e.eventName), ["100 FR SCY"]);
});

test("the heat labels lanes by date and survives a share link without the full name", () => {
  const milestones = pickProgression([swim("2024-10-12", 66.2), swim("2025-06-20", 62.8), swim("2026-03-01", 60.1)]);
  const heat = pastSelfHeat({ swimmerId: 7, firstName: "Avery", lastName: "Thompson", displayName: "Avery T.", isMinor: true, visibility: "private" }, milestones)!;
  assert.equal(heat.heatName, "Avery T.: 100 Yard Freestyle");
  const model: RaceModel = { ...heat, ghosts: [], revealFullNames: true, watermark: { enabled: true, text: "LaneReel" } };
  const race = projectRace(model, 5);
  assert.deepEqual(race.swimmers.map((s) => s.name), ["Oct 2024", "Jun 2025", "Current PB"]);
  // One swimmer: the same person in every lane.
  assert.equal(new Set(race.swimmers.map((s) => s.look)).size, 1);
  const link = encodeShare(shareFromModel(model));
  const shared = decodeShare(link);
  assert.ok(!("error" in shared));
  assert.ok(!JSON.stringify(shared).includes("Thompson"));
  assert.deepEqual(shared.lanes.map((l) => l.label), ["Oct 2024", "Jun 2025", "Current PB"]);
  assert.equal(applyShareToLane(heat.lanes[3]!, shared.lanes[0]!).label, "Oct 2024");
  assert.equal(pastSelfHeat({ swimmerId: 7, firstName: "A", lastName: "T", displayName: "A T.", isMinor: true, visibility: "private" }, milestones.slice(0, 1)), null);
});

test("only date and best labels are accepted from a link", () => {
  for (const ok of ["Oct 2024", "Mar 1, 2025", "Current PB", "New PB", "Old PB"]) assert.ok(isLaneLabel(ok), ok);
  for (const bad of ["Avery Thompson", "", "Oct 2024 Avery", 5, null]) assert.ok(!isLaneLabel(bad), String(bad));
});
