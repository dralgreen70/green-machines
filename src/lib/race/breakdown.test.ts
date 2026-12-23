import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { breakdown, touchTimes } from "./breakdown";
import { splitsFromIntervals } from "./timing";
import type { Stroke } from "./types";

const swim = (intervals: number[], each: number, time?: number) => ({
  timeInSeconds: time ?? Math.round(intervals.reduce((a, b) => a + b, 0) * 100) / 100,
  splits: splitsFromIntervals(intervals, each),
});
const free100 = { distance: 100, stroke: "freestyle" as Stroke, lengths: 4 };

describe("where the time went", () => {
  it("finds the stretch that made the difference", () => {
    const b = breakdown(swim([13, 15, 15.1, 15.2], 25), swim([13.1, 15.2, 15.9, 15.3], 25), free100)!;
    assert.deepEqual(b.rows.map((r) => r.gained), [0.1, 0.2, 0.8, 0.1]);
    assert.deepEqual(b.rows.map((r) => r.ahead), [0.1, 0.3, 1.1, 1.2]);
    assert.equal(b.key, 2);
    assert.equal(b.summary, "1.20s faster. The biggest gain was 50 to 75: 0.80s.");
    assert.deepEqual([b.halves, b.halvesBefore], [{ first: 28, second: 30.3 }, { first: 28.3, second: 31.2 }]);
  });

  it("says where time was lost on a slower swim", () => {
    const b = breakdown(swim([13, 15.2, 16, 16], 25), swim([13.1, 15.2, 15.1, 15.3], 25), free100)!;
    assert.match(b.summary, /^1\.50s slower\. The most was lost in 50 to 75: 0\.90s\.$/);
  });

  it("compares a 25-split file with a 50-split one where both have a touch", () => {
    const b = breakdown(swim([13, 15, 15, 15], 25), swim([28.5, 31], 50), free100)!;
    assert.deepEqual(b.rows.map((r) => [r.from, r.to, r.gained]), [[0, 50, 0.5], [50, 100, 1]]);
  });

  it("names the strokes in a medley", () => {
    const b = breakdown(swim([30, 34, 40, 31], 50), swim([30, 36, 40.5, 31], 50), { distance: 200, stroke: "im", lengths: 8 })!;
    assert.deepEqual(b.rows.map((r) => r.stroke), ["Butterfly", "Backstroke", "Breaststroke", "Freestyle"]);
    assert.match(b.summary, /the backstroke: 2\.00s/);
  });

  it("fills in the finish, and won't use splits that don't fit", () => {
    assert.deepEqual([...touchTimes({ timeInSeconds: 60, splits: splitsFromIntervals([29], 50) }, 100)!], [[50, 29], [100, 60]]);
    assert.equal(touchTimes(swim([13, 15, 15, 15], 25, 61), 100), null);
    assert.equal(touchTimes({ timeInSeconds: 60, splits: splitsFromIntervals([13, 47], 50) }, 100), null);
    assert.equal(touchTimes({ timeInSeconds: 60, splits: [] }, 100), null);
    assert.equal(breakdown({ timeInSeconds: 60, splits: [] }, null, free100), null);
    const alone = breakdown(swim([28, 31], 50), { timeInSeconds: 61, splits: [] }, free100)!;
    assert.equal(alone.missing, "other");
    assert.match(alone.summary, /3\.00s slower than the first, which had the dive/);
  });
});
