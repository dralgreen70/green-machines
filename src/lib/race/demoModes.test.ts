import assert from "node:assert/strict";
import { test } from "node:test";
import { cutCallout, nextCut } from "../standards";
import { createModeDemo, isDemoMode } from "./demo";
import { projectRace } from "./project";
import type { RaceModel } from "./types";

const model = (mode: Parameters<typeof createModeDemo>[0]) =>
  ({ ...createModeDemo(mode), revealFullNames: false, watermark: { enabled: true, text: "LaneReel" } }) as RaceModel;

test("the past-self demo shows four steps of one swimmer", () => {
  assert.deepEqual(projectRace(model("past-self"), 3).swimmers.map((s) => s.name), ["Oct 2024", "Mar 2025", "Nov 2025", "Current PB"]);
});

test("the together demo has a close finish and initials only", () => {
  const { standings } = projectRace(model("together"), 200);
  assert.deepEqual(standings.map((s) => s.name), ["Tess R.", "Quinn H.", "Nora V.", "Riley R."]);
  assert.ok(standings[1]!.timeInSeconds - standings[0]!.timeInSeconds < 0.3);
});

test("the next-cut demo is the 0.42 seconds the homepage promises", () => {
  const demo = createModeDemo("next-cut");
  const cut = nextCut({ ...demo.cut!, course: "SCY", distance: 100, stroke: "freestyle" }, demo.lanes[demo.focus]!.timeInSeconds!);
  assert.equal(cutCallout(cut!), "0.42s to A Cut");
});

test("only known demos open", () => {
  assert.ok(isDemoMode("past-self") && isDemoMode("together") && isDemoMode("next-cut"));
  assert.ok(!isDemoMode("1") && !isDemoMode(null));
});
