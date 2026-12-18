import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { collapseRounds, planSwims, type StoredTime } from "./dedupe";
import type { LscSwim, TrackedSwimmer } from "./types";

const madyson: TrackedSwimmer = { id: 1, firstName: "Madyson", lastName: "Green" };

function swim(overrides: Partial<LscSwim> = {}): LscSwim {
  return {
    swimmer: madyson,
    eventName: "100 FR SCY",
    timeInSeconds: 59.03,
    date: "2026-11-14",
    meetName: "TCA Splash Down",
    course: "SCY",
    splits: [],
    round: "",
    source: "pacific",
    ...overrides,
  };
}

describe("LSC dedupe", () => {
  it("keeps the final when prelims and finals share a meet slot", () => {
    const [kept] = collapseRounds([
      swim({ round: "prelim", timeInSeconds: 60.49, splits: [{ distance: 50, splitTime: 29.79, cumulativeSplitTime: 29.79 }] }),
      swim({
        round: "final",
        timeInSeconds: 59.03,
        splits: [
          { distance: 50, splitTime: 28.5, cumulativeSplitTime: 28.5 },
          { distance: 100, splitTime: 30.53, cumulativeSplitTime: 59.03 },
        ],
      }),
    ]);
    assert.equal(kept?.timeInSeconds, 59.03);
    assert.equal(kept?.splits.length, 2);
  });

  it("skips a swim we already have, backfills missing splits, and keeps a prelim when the final arrives", () => {
    const existing: StoredTime[] = [
      { id: 10, eventName: "100 FR SCY", timeInSeconds: 59.03, date: "2026-11-14T12:00:00.000Z", meetName: "Splash", course: "SCY", splitCount: 0 },
      { id: 11, eventName: "50 FR SCY", timeInSeconds: 28.2, date: "2026-11-14", meetName: "TCA Splash Down", course: "SCY", splitCount: 0 },
    ];
    const plans = planSwims(
      [
        swim({ splits: [{ distance: 50, splitTime: 27.88, cumulativeSplitTime: 27.88 }] }),
        swim({ eventName: "50 FR SCY", timeInSeconds: 27.27, round: "final" }),
        swim({ eventName: "200 FR SCY", timeInSeconds: 129.71, date: "2026-11-15" }),
      ],
      existing
    );
    const hundred = plans.find((plan) => plan.swim.eventName === "100 FR SCY")!;
    assert.equal(hundred.insert, false);
    assert.equal(hundred.backfillSplits, true);
    assert.equal(hundred.updateMeet, true);
    assert.equal(hundred.existingId, 10);
    const fifty = plans.find((plan) => plan.swim.eventName === "50 FR SCY")!;
    // 28.20 (prelim) stays; the 27.27 final is its own swim.
    assert.equal(fifty.insert, true);
    assert.equal(fifty.existingId, null);
    const two = plans.find((plan) => plan.swim.eventName === "200 FR SCY")!;
    assert.equal(two.insert, true);
  });

  it("treats a PDF meet-start date as the same swim as a session day inside the meet", () => {
    const existing: StoredTime[] = [
      { id: 7, eventName: "100 BK SCY", timeInSeconds: 60.85, date: "2026-12-06", meetName: "Uploaded", course: "SCY", splitCount: 2 },
    ];
    const [plan] = planSwims(
      [swim({ eventName: "100 BK SCY", timeInSeconds: 60.85, date: "2026-12-04", meetEnd: "2026-12-06", meetName: "NTSI SC Age Group Championships", source: "north-texas" })],
      existing
    );
    assert.equal(plan?.insert, false);
    assert.equal(plan?.updateMeet, true);
    assert.equal(plan?.backfillSplits, false);
    const repeat = planSwims(
      [swim({ eventName: "100 BK SCY", timeInSeconds: 60.85, date: "2026-12-04", meetEnd: "2026-12-06", meetName: "NTSI SC Age Group Championships" })],
      [{ ...existing[0]!, meetName: "NTSI SC Age Group Championships" }]
    );
    assert.equal(repeat[0]?.insert, false);
    assert.equal(repeat[0]?.updateMeet, false);
    assert.equal(repeat[0]?.backfillSplits, false);
  });
});
