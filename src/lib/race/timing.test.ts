import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { strokeForLength, turnStyle } from "./events";
import {
  compareToGhost,
  distanceAtTime,
  formatGap,
  parseSplitField,
  progressAt,
  standingsAt,
  timeAtDistance,
  wallPhase,
  type RankedSwimmer,
} from "./timing";
import type { SwimmerClock } from "./types";

function clock(partial: Partial<SwimmerClock> & Pick<SwimmerClock, "timeInSeconds">): SwimmerClock {
  return {
    lengths: 4,
    splits: [],
    poolLength: 25,
    ...partial,
  };
}

function swimmer(
  laneIndex: number,
  time: number,
  splits: SwimmerClock["splits"] = []
): RankedSwimmer {
  return {
    laneIndex,
    lane: laneIndex + 1,
    name: `Lane ${laneIndex + 1}`,
    color: "#22c55e",
    stroke: "freestyle",
    clock: clock({ timeInSeconds: time, splits }),
  };
}

describe("race position", () => {
  it("starts at the near wall and finishes a 100 on the near wall", () => {
    const race = clock({ timeInSeconds: 60 });
    const start = progressAt(race, 0, "freestyle");
    assert.equal(start.fraction, 0);
    assert.equal(start.direction, "right");
    assert.equal(start.finished, false);

    const finish = progressAt(race, 60, "freestyle");
    assert.equal(finish.finished, true);
    assert.equal(finish.fraction, 0);
    assert.equal(finish.distance, 100);
  });

  it("finishes a one-length swim at the far wall", () => {
    const race = clock({ timeInSeconds: 30, lengths: 1 });
    const finish = progressAt(race, 30, "freestyle");
    assert.equal(finish.fraction, 1);
    assert.equal(finish.direction, "right");
  });

  it("reaches the far wall halfway through an even-paced 50", () => {
    const race = clock({ timeInSeconds: 40, lengths: 2 });
    const mid = progressAt(race, 20, "freestyle");
    assert.equal(mid.distance, 25);
    assert.equal(mid.lengthIndex, 1);
    assert.ok(Math.abs(mid.fraction - 1) < 0.001 || mid.withinLength < 0.001);
  });

  it("follows 50 splits as two lengths each", () => {
    const race = clock({
      timeInSeconds: 58.42,
      splits: [
        { distance: 50, splitTime: 28.1, cumulativeSplitTime: 28.1 },
        { distance: 100, splitTime: 30.32, cumulativeSplitTime: 58.42 },
      ],
    });
    const atFirstSplit = progressAt(race, 28.1, "freestyle");
    assert.ok(Math.abs(atFirstSplit.distance - 50) < 0.05);
    assert.equal(atFirstSplit.fraction, 0);

    const halfwayFirst = distanceAtTime(race, 14.05);
    assert.ok(Math.abs(halfwayFirst - 25) < 0.05);

    const late = distanceAtTime(race, 28.1 + 15.16);
    assert.ok(Math.abs(late - 75) < 0.2);
    assert.ok(Math.abs(timeAtDistance(race, 50) - 28.1) < 0.05);
  });

  it("uses a faster opening split to cover more of the pool early", () => {
    const even = clock({ timeInSeconds: 60 });
    const fastOpen = clock({
      timeInSeconds: 60,
      splits: [
        { distance: 50, splitTime: 20, cumulativeSplitTime: 20 },
        { distance: 100, splitTime: 40, cumulativeSplitTime: 60 },
      ],
    });
    assert.ok(distanceAtTime(fastOpen, 10) > distanceAtTime(even, 10));
  });
});

describe("strokes, walls, and ghosts", () => {
  it("rotates IM through fly, back, breast, and free", () => {
    assert.equal(strokeForLength("im", 0, 8), "butterfly");
    assert.equal(strokeForLength("im", 2, 8), "backstroke");
    assert.equal(strokeForLength("im", 4, 8), "breaststroke");
    assert.equal(strokeForLength("im", 6, 8), "freestyle");
    assert.equal(strokeForLength("freestyle", 3, 8), "freestyle");
    assert.equal(turnStyle("butterfly"), "touch");
    assert.equal(turnStyle("freestyle"), "flip");
    assert.equal(turnStyle("backstroke"), "flip");
  });

  it("marks the approach, the turn, and the finish", () => {
    const race = clock({ timeInSeconds: 60, lengths: 4 });
    const approach = progressAt(race, 14, "freestyle");
    approach.withinLength = 0.95;
    approach.lengthIndex = 0;
    approach.finished = false;
    assert.equal(wallPhase(approach, 4), "approach");

    const turn = progressAt(race, 16, "freestyle");
    turn.withinLength = 0.04;
    turn.lengthIndex = 1;
    turn.finished = false;
    assert.equal(wallPhase(turn, 4), "turn");

    const done = progressAt(race, 60, "freestyle");
    assert.equal(wallPhase(done, 4), "finish");
  });

  it("ranks the leader, reports the live gap, and compares a ghost", () => {
    const rows = standingsAt([swimmer(0, 50), swimmer(1, 60)], 25);
    assert.equal(rows[0]?.lane, 1);
    assert.equal(rows[0]?.place, 1);
    assert.equal(formatGap(rows[0]!.gapSeconds, 1), "LEAD");
    assert.equal(rows[1]?.lane, 2);
    assert.ok(Math.abs(rows[1]!.gapSeconds - 4.17) < 0.02);
    assert.equal(formatGap(rows[1]!.gapSeconds, 2).startsWith("+"), true);

    const finished = standingsAt([swimmer(0, 50), swimmer(1, 60)], 70);
    assert.equal(finished[0]?.lane, 1);
    assert.equal(finished[1]?.finished, true);
    assert.ok(Math.abs(finished[1]!.gapSeconds - 10) < 0.001);
  });

  it("says how far ahead a swimmer is of a target, a past swim, and a cut", () => {
    const swimmerClock = clock({ timeInSeconds: 50 });
    const past = clock({ timeInSeconds: 60 });
    const atHalf = compareToGhost(swimmerClock, past, 25);
    assert.ok(Math.abs(atHalf.aheadBySeconds - 5) < 0.02);

    const cut = clock({ timeInSeconds: 55, lengths: 4 });
    const cutAt = progressAt(cut, 0, "freestyle");
    assert.equal(cutAt.fraction, 0);
    const moving = progressAt(cut, 13.75, "freestyle");
    assert.ok(moving.distance > 20 && moving.distance < 30);
  });

  it("parses manual interval and cumulative splits", () => {
    const intervals = parseSplitField("28.10, 30.32", 58.42, 100);
    assert.equal(intervals.length, 2);
    assert.equal(intervals[0]?.splitTime, 28.1);
    assert.equal(intervals[1]?.cumulativeSplitTime, 58.42);
    assert.equal(intervals[1]?.distance, 100);

    const cumulative = parseSplitField("28.10 58.42", 58.42, 100);
    assert.equal(cumulative[0]?.distance, 50);
    assert.equal(cumulative[1]?.splitTime, 30.32);
  });
});
