import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ParsedSwim } from "@/lib/race/types";
import {
  athletesIn,
  canonicalEventName,
  commonMeet,
  matchRoster,
  planUpload,
  sameSwim,
  toUploadSwim,
  validateUploadSwim,
  type ExistingTime,
} from "./plan";

function parsed(firstName: string, lastName: string, distance: number, stroke: ParsedSwim["stroke"], time: number, date = "2026-03-07"): ParsedSwim {
  return {
    firstName,
    lastName,
    isMinor: true,
    eventName: `${distance} ${stroke}`,
    distance,
    stroke,
    course: "SCY",
    timeInSeconds: time,
    splits: [],
    meetName: "Spring Champs",
    date,
  };
}

describe("parent uploads", () => {
  it("names events the way the USA Swimming sync does", () => {
    assert.equal(canonicalEventName(50, "freestyle", "SCY"), "50 FR SCY");
    assert.equal(canonicalEventName(200, "im", "LCM"), "200 IM LCM");
    assert.equal(canonicalEventName(100, "butterfly", "SCM"), "100 FL SCM");
  });

  it("matches roster swimmers to file names, including short first names", () => {
    const athletes = athletesIn([
      parsed("Mady", "Green", 50, "freestyle", 29.5),
      parsed("Madyson", "Green", 100, "freestyle", 65.4),
      parsed("Lilly", "Green", 50, "backstroke", 35.2),
      parsed("Lily", "Greene", 50, "freestyle", 31),
      parsed("Ava", "Smith", 50, "freestyle", 30),
    ]);
    const roster = [
      { id: 1, firstName: "Madyson", lastName: "Green" },
      { id: 2, firstName: "Lilly", lastName: "Green" },
      { id: 3, firstName: "Sydney", lastName: "Green" },
    ];
    const match = matchRoster(roster, athletes);
    assert.deepEqual(match.get(1), ["green|mady", "green|madyson"]);
    assert.deepEqual(match.get(2), ["green|lilly"]);
    assert.deepEqual(match.get(3), [], "Lily Greene is someone else");
  });

  it("fills in a missing meet name and date, and drops swims it can't place", () => {
    const swim = { ...parsed("Mady", "Green", 100, "freestyle", 65.4), meetName: "", date: "" };
    assert.deepEqual(toUploadSwim(swim, { meetName: "Mr Freeze", date: "2026-01-17" }), {
      eventName: "100 FR SCY",
      timeInSeconds: 65.4,
      date: "2026-01-17",
      meetName: "Mr Freeze",
      course: "SCY",
      splits: [],
    });
    assert.equal(toUploadSwim(swim, { meetName: "", date: "" }), null);
    assert.equal(toUploadSwim({ ...swim, distance: null }, { meetName: "M", date: "2026-01-17" }), null);
    assert.deepEqual(commonMeet([parsed("A", "B", 50, "freestyle", 30), { ...parsed("A", "B", 50, "freestyle", 30), date: "" }]), {
      meetName: "Spring Champs",
      date: "2026-03-07",
    });
  });

  it("refuses swims that don't make sense", () => {
    const good = { eventName: "100 FR SCY", course: "SCY", timeInSeconds: 65.4, date: "2026-01-17", meetName: "M", splits: [] };
    assert.equal(typeof validateUploadSwim(good), "object");
    assert.match(validateUploadSwim({ ...good, eventName: "100 Free" }) as string, /unknown event/);
    assert.match(validateUploadSwim({ ...good, course: "LCM" }) as string, /course/);
    assert.match(validateUploadSwim({ ...good, timeInSeconds: 3 }) as string, /believable/);
    assert.match(validateUploadSwim({ ...good, date: "" }) as string, /date/);
    assert.match(
      validateUploadSwim({ ...good, splits: [{ distance: 50, splitTime: 31, cumulativeSplitTime: 99 }] }) as string,
      /splits/
    );
  });

  it("treats the same swim under a different meet name as a duplicate", () => {
    assert.ok(
      sameSwim(
        { eventName: "50 FR SCY", timeInSeconds: 29.87, date: "2026-01-17T08:00:00.000Z" },
        { eventName: "50 FR SCY", timeInSeconds: 29.87, date: "2026-01-18" }
      )
    );
    assert.ok(!sameSwim({ eventName: "50 FR SCY", timeInSeconds: 29.87, date: "2026-01-17" }, { eventName: "50 FR SCY", timeInSeconds: 29.88, date: "2026-01-17" }));
  });

  it("plans new swims, duplicates, and swims that add splits, with best times", () => {
    const existing: ExistingTime[] = [
      { id: 10, eventName: "50 FR SCY", timeInSeconds: 30.1, date: "2025-11-09T08:00:00.000Z", meetName: "Nov", splitCount: 0 },
      { id: 11, eventName: "100 FR SCY", timeInSeconds: 66.1, date: "2026-01-17T08:00:00.000Z", meetName: "2026-NT Mr Freeze", splitCount: 0 },
      { id: 12, eventName: "50 BK SCY", timeInSeconds: 35.7, date: "2026-01-17T08:00:00.000Z", meetName: "2026-NT Mr Freeze", splitCount: 0 },
    ];
    const splits = [
      { distance: 50, splitTime: 31.4, cumulativeSplitTime: 31.4 },
      { distance: 100, splitTime: 34.7, cumulativeSplitTime: 66.1 },
    ];
    const base = { date: "2026-01-17", meetName: "Mr Freeze Open", course: "SCY" as const, splits: [] };
    const plan = planUpload(
      [
        { ...base, eventName: "50 FR SCY", timeInSeconds: 29.5 },
        { ...base, eventName: "50 FR SCY", timeInSeconds: 29.5 },
        { ...base, eventName: "100 FR SCY", timeInSeconds: 66.1, splits },
        { ...base, eventName: "50 BK SCY", timeInSeconds: 35.7 },
      ],
      existing
    );
    assert.equal(plan.length, 3, "the repeated row is dropped");
    const free = plan.find((p) => p.eventName === "50 FR SCY")!;
    assert.equal(free.status, "new");
    assert.equal(free.previousBest, 30.1);
    assert.equal(free.meetName, "2026-NT Mr Freeze", "joins the meet we already had");
    assert.ok(free.isBest);
    const hundred = plan.find((p) => p.eventName === "100 FR SCY")!;
    assert.equal(hundred.status, "adds-splits");
    assert.equal(hundred.existingId, 11);
    assert.equal(plan.find((p) => p.eventName === "50 BK SCY")!.status, "duplicate");
  });
});
