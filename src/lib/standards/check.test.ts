import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { closest, cutCheck, nextAgeUp, type BestTime } from "./check";
import { eventsWithStandards, standardsFor } from "./index";

const group = { table: "girls" as const, ageGroup: "11-12" as const };
const cuts = standardsFor({ ...group, course: "SCY", distance: 100, stroke: "freestyle" })!;
const best = (time: number, distance = 100): BestTime => ({ course: "SCY", distance, stroke: "freestyle", time });

describe("cut check", () => {
  it("covers every event once, swum or not", () => {
    const rows = cutCheck([best(cuts[2]!.time + 0.42)], group, "SCY");
    assert.equal(rows.length, eventsWithStandards(group, "SCY").length);
    assert.ok(rows.length > 12);
    const free = rows.find((r) => r.event.distance === 100 && r.event.stroke === "freestyle")!;
    assert.deepEqual([free.has, free.next?.level, free.next?.gap], ["BB", "A", 0.42]);
    assert.equal(rows.filter((r) => r.time != null).length, 1);
  });

  it("counts a time on the standard, and one past the top", () => {
    const row = (time: number) => cutCheck([best(time)], group, "SCY").find((r) => r.time === time)!;
    assert.equal(row(cuts[0]!.time).has, "B");
    assert.equal(row(cuts[0]!.time + 0.01).has, null);
    assert.deepEqual([row(cuts[5]!.time - 1).has, row(cuts[5]!.time - 1).next], ["AAAA", null]);
  });

  it("ranks the closest by share of the race, not seconds", () => {
    const long = standardsFor({ ...group, course: "SCY", distance: 500, stroke: "freestyle" })!;
    const rows = cutCheck([best(cuts[2]!.time + 1), best(long[2]!.time + 1.5, 500)], group, "SCY");
    assert.deepEqual(closest(rows).map((r) => r.event.distance), [500, 100]);
  });

  it("knows when the age group changes", () => {
    assert.deepEqual(nextAgeUp({ month: 3, year: 2014 }, "2026-12-22"), { ageGroup: "13-14", month: 3, year: 2027 });
    assert.deepEqual(nextAgeUp({ month: 6, year: 2013 }, "2026-12-22"), { ageGroup: "15-16", month: 6, year: 2028 });
    assert.deepEqual(nextAgeUp({ month: 1, year: 2009 }, "2026-12-22"), { ageGroup: null, month: 1, year: 2028 });
    assert.equal(nextAgeUp({ month: 1, year: 2000 }, "2026-12-22"), null);
  });
});
