import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { followCamera, LANE_WIDTH_UNITS } from "./render/camera";
import { poseFor, underwaterDistance } from "./render/pose";
import { buildTimeline, HIGHLIGHT_MAX_SPEED, HIGHLIGHT_OPENING, INTRO_SECONDS, MAX_RACE_VIDEO_SECONDS, OUTRO_SECONDS } from "./render/timeline";
import { progressAt } from "./timing";

const fifty = { timeInSeconds: 30, lengths: 2, splits: [], poolLength: 25 };

describe("broadcast timeline", () => {
  it("maps video time to race time with an intro and a slow-motion finish", () => {
    const t = buildTimeline(60, 58, 1);
    assert.equal(t.intro, INTRO_SECONDS);
    assert.equal(t.raceTimeAt(0), 0);
    assert.equal(t.raceTimeAt(INTRO_SECONDS + 10), 10);
    assert.ok(t.slow);
    // Slow motion stretches the finish window.
    const enterSlow = t.videoTimeAt(t.slow.from);
    const leaveSlow = t.videoTimeAt(t.slow.to);
    assert.ok(Math.abs(leaveSlow - enterSlow - (t.slow.to - t.slow.from) / t.slow.rate) < 1e-9);
    assert.equal(t.raceTimeAt(t.raceEndsAt), 60);
    assert.equal(t.total, t.raceEndsAt + OUTRO_SECONDS);
  });

  it("round-trips between race time and video time", () => {
    const t = buildTimeline(65.45, 57.9, 1.5);
    for (const race of [0, 3, 20, 56.9, 57.5, 58.2, 60, 65.45]) {
      assert.ok(Math.abs(t.raceTimeAt(t.videoTimeAt(race)) - race) < 1e-6, `race ${race}`);
    }
  });

  it("speeds up long races so the clip stays shareable", () => {
    const t = buildTimeline(1000, null, 1);
    assert.ok(t.speed > 1);
    assert.ok(t.raceEndsAt - t.intro <= MAX_RACE_VIDEO_SECONDS + 1e-6);
    // The finish still gets slow motion, even when the race is sped up.
    assert.ok(buildTimeline(1000, 990, 1).slow);
  });

  it("accepts a shorter intro, hold, and race cap for reels", () => {
    const t = buildTimeline(60, 58, 1, { intro: 1.5, outro: 3, maxRaceSeconds: 15 });
    assert.equal(t.intro, 1.5);
    assert.equal(t.total - t.raceEndsAt, 3);
    assert.equal(t.speed, 4);
  });
});

describe("highlight timeline", () => {
  const opts = (walls: number[]) => ({ intro: 2, outro: 3, maxRaceSeconds: 22, highlight: { walls } });

  it("plays a 50 close to real speed without cutting", () => {
    const t = buildTimeline(30, 29.8, 1, opts([14.5]));
    assert.equal(t.cut, null);
    assert.ok(t.speed <= HIGHLIGHT_MAX_SPEED);
  });

  it("cuts a long race at a wall instead of fast-forwarding", () => {
    // 100 fly, leader turning at 17, 36, 55.
    const t = buildTimeline(74.6, 74.6, 1, opts([17, 36, 55]));
    assert.equal(t.speed, 1);
    assert.ok(t.cut);
    assert.equal(t.cut.from, HIGHLIGHT_OPENING);
    assert.ok(Math.abs(t.cut.to - 54.6) < 1e-9, `cut to ${t.cut.to}`);
    assert.ok(t.raceEndsAt - t.intro < 27, `race video ${t.raceEndsAt - t.intro}`);
    // Race time is continuous on each side of the cut, and skipped moments map to the cut.
    assert.ok(Math.abs(t.raceTimeAt(t.cut.video - 1e-6) - HIGHLIGHT_OPENING) < 1e-3);
    assert.ok(Math.abs(t.raceTimeAt(t.cut.video + 0.5) - (t.cut.to + 0.5)) < 1e-9);
    assert.equal(t.videoTimeAt(30), t.cut.video);
    for (const race of [0, 3, 60, 70, 74, 74.6]) {
      assert.ok(Math.abs(t.raceTimeAt(t.videoTimeAt(race)) - race) < 1e-6, `race ${race}`);
    }
  });
});

describe("follow camera", () => {
  const base = { poolLength: 25, viewWidth: 1080, viewHeight: 1920, samples: [] };

  it("frames the occupied lanes at true proportions", () => {
    const box = followCamera({ ...base, lanes: [2, 3, 4], framing: "start" });
    assert.ok(box.y0 <= 2 && box.y1 >= 5);
    const along = box.x1 - box.x0;
    const ratio = along / ((box.y1 - box.y0) * LANE_WIDTH_UNITS);
    assert.ok(Math.abs(ratio - 1920 / 1080) < 1e-9);
  });

  it("tracks the swimmers and keeps the window inside the deck", () => {
    const near = followCamera({ ...base, lanes: [4], framing: "follow", samples: [{ xs: [2, 3], leaderX: 3 }] });
    const far = followCamera({ ...base, lanes: [4], framing: "follow", samples: [{ xs: [23, 24], leaderX: 24 }] });
    assert.ok(far.x0 > near.x0);
    assert.ok(near.x0 >= -2.6 - 1e-9);
    assert.ok(far.x1 <= 25 + 1.8 + 1e-9);
  });

  it("can look past the deck to clear overlays", () => {
    const plain = followCamera({ ...base, lanes: [4], framing: "start" });
    const safe = followCamera({ ...base, lanes: [4], framing: "start", safe: { before: 0.2, after: 0.2 } });
    assert.ok(safe.x0 < plain.x0);
  });
});

describe("swimmer pose", () => {
  it("dives, swims underwater, surfaces, turns, and finishes", () => {
    assert.equal(poseFor(progressAt(fifty, 0.3, "freestyle"), 25).mode, "dive");
    const uw = poseFor(progressAt(fifty, 1.5, "freestyle"), 25);
    assert.equal(uw.mode, "underwater");
    assert.ok(uw.along < underwaterDistance("freestyle"));
    assert.equal(poseFor(progressAt(fifty, 7, "freestyle"), 25).mode, "surface");
    assert.equal(poseFor(progressAt(fifty, 14.7, "freestyle"), 25).mode, "flip");
    const back = poseFor(progressAt(fifty, 20, "freestyle"), 25);
    assert.equal(back.heading, -1);
    assert.ok(Math.abs(back.worldX - (25 - back.along)) < 1e-9);
    const done = poseFor(progressAt(fifty, 31, "freestyle"), 25);
    assert.equal(done.mode, "finished");
    assert.equal(done.worldX, 0);
  });

  it("uses a two-hand touch for breaststroke turns", () => {
    assert.equal(poseFor(progressAt(fifty, 14.8, "breaststroke"), 25).mode, "touch");
  });
});
