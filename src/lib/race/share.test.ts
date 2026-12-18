import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emptyLane } from "./lanes";
import { profileIsMinor, safeDisplayName, shareLabel } from "./privacy";
import { decodeShare, encodeShare, sanitizeShare, shareFromModel } from "./share";
import type { RaceModel } from "./types";

describe("privacy and share links", () => {
  it("keeps unknown and under-18 swimmers minor", () => {
    assert.equal(profileIsMinor({}), true);
    assert.equal(profileIsMinor({ age: 13 }), true);
    assert.equal(profileIsMinor({ age: 18 }), false);
    assert.equal(profileIsMinor({ isMinor: false, age: 12 }), true);
    assert.equal(
      profileIsMinor({ dateOfBirth: "2013-01-13", now: new Date("2026-12-18") }),
      true
    );
    assert.equal(safeDisplayName("Madyson", "Green"), "Madyson G.");
  });

  it("spell out only public adults, and share links drop minor last names", () => {
    assert.equal(
      shareLabel("Madyson", "Green", { isMinor: true, visibility: "public" }),
      "Madyson G."
    );
    assert.equal(
      shareLabel("Alex", "Coach", { isMinor: false, visibility: "private" }),
      "Alex C."
    );
    assert.equal(
      shareLabel("Alex", "Coach", { isMinor: false, visibility: "public" }),
      "Alex Coach"
    );

    const lane = emptyLane(3);
    lane.firstName = "Madyson";
    lane.lastName = "Green";
    lane.isMinor = true;
    lane.visibility = "private";
    lane.timeInSeconds = 58.42;
    lane.eventName = "100 Freestyle SCY";
    lane.splits = [
      { distance: 50, splitTime: 28.1, cumulativeSplitTime: 28.1 },
      { distance: 100, splitTime: 30.32, cumulativeSplitTime: 58.42 },
    ];
    const model: RaceModel = {
      heatName: "100 Yard Freestyle",
      course: "SCY",
      lanes: Array.from({ length: 10 }, (_, index) => (index === 3 ? lane : emptyLane(index))),
      ghosts: [
        {
          id: "cut",
          mode: "cut",
          label: "AA Cut",
          timeInSeconds: 55,
          splits: [],
          lengths: 4,
          stroke: "freestyle",
          course: "SCY",
          laneIndex: null,
          color: "#fbbf24",
        },
      ],
      revealFullNames: true,
      watermark: { enabled: true, text: "The Green Machines" },
    };
    const setup = shareFromModel(model);
    assert.equal(setup.lanes.length, 1);
    assert.equal(setup.lanes[0]?.name, "Madyson G.");
    assert.equal(JSON.stringify(setup.lanes).includes("Green"), false);
    assert.equal(setup.lanes[0]?.splits[0], 28.1);
    assert.equal(setup.ghosts[0]?.mode, "cut");
    assert.equal(setup.watermark.enabled, true);

    const roundTrip = decodeShare(encodeShare(setup));
    assert.ok(!("error" in roundTrip));
    if (!("error" in roundTrip)) {
      assert.equal(roundTrip.lanes[0]?.name, "Madyson G.");
      assert.equal(roundTrip.event, "100 Yard Freestyle");
      assert.equal(roundTrip.ghosts[0]?.time, 55);
    }
  });

  it("rejects a tampered link and still redacts raw names on the server", () => {
    const bad = decodeShare("not-a-link");
    assert.ok("error" in bad);

    const sanitized = sanitizeShare({
      event: "100 Free",
      course: "SCY",
      lanes: [
        {
          lane: 4,
          firstName: "Lilly",
          lastName: "Green",
          isMinor: true,
          visibility: "public",
          time: 62.15,
          stroke: "freestyle",
          lengths: 4,
        },
      ],
    });
    assert.ok(!("error" in sanitized));
    if (!("error" in sanitized)) {
      assert.equal(sanitized.lanes[0]?.name, "Lilly G.");
      assert.equal(JSON.stringify(sanitized.lanes).includes("Green"), false);
    }
  });
});
