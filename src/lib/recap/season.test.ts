import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { standardsFor } from "../standards";
import { meetsFor, type RecapTime } from "./recap";
import { newCuts, seasonName, seasonRecap, seasonsIn } from "./season";
import { sharedMeets } from "./together";

let id = 0;
const swim = (eventName: string, timeInSeconds: number, date: string, meetName = `Meet ${date}`): RecapTime => ({
  id: ++id, eventName, course: eventName.split(" ")[2]!, timeInSeconds, date: `${date}T12:00:00.000Z`, meetName, splits: [],
});

describe("season recap", () => {
  const meets = meetsFor([
    swim("100 FR SCY", 66, "2026-02-01"),
    swim("100 FR SCY", 64.5, "2026-10-01"),
    swim("100 FR SCY", 63, "2026-12-01"),
    swim("100 FR SCY", 63.8, "2027-01-10"),
    swim("50 FL SCY", 34, "2026-10-01"),
    swim("50 FL SCY", 33.2, "2026-12-01"),
    swim("200 IM SCY", 150, "2026-12-01"),
    swim("50 FR SCY", 29, "2026-02-01"),
    swim("50 FR SCY", 29.6, "2026-12-01"),
  ]);
  const season = seasonRecap(meets, 2026)!;

  it("measures each event from before the season, or from its first swim", () => {
    assert.deepEqual(seasonsIn(meets), [2026, 2025]);
    assert.equal(seasonName(2026), "2026-27 season");
    assert.deepEqual(season.recap.swims.map((s) => [s.time.eventName, s.drop, s.isBest, s.firstSwim]), [
      ["100 FR SCY", 3, true, false],
      ["50 FL SCY", 0.8, true, false],
      ["50 FR SCY", -0.6, false, false],
      ["200 IM SCY", null, false, true],
    ]);
    assert.deepEqual([season.recap.bests, season.recap.totalDrop, season.meets.length, season.swims], [2, 3.8, 3, 7]);
    assert.equal(seasonRecap(meets, 2020), null);
  });

  it("lists only cuts that are new", () => {
    const group = { table: "girls" as const, ageGroup: "11-12" as const };
    const cuts = standardsFor({ ...group, course: "SCY", distance: 100, stroke: "freestyle" })!;
    const s = seasonRecap(meetsFor([swim("100 FR SCY", cuts[1]!.time, "2026-02-01"), swim("100 FR SCY", cuts[2]!.time, "2026-10-01")]), 2026)!;
    assert.deepEqual(newCuts(s.recap.swims, group).map((c) => c.level), ["A"]);
    const same = seasonRecap(meetsFor([swim("100 FR SCY", cuts[2]!.time, "2026-02-01"), swim("100 FR SCY", cuts[2]!.time - 0.01, "2026-10-01")]), 2026)!;
    assert.deepEqual(newCuts(same.recap.swims, group), []);
  });
});

describe("meets swum together", () => {
  it("joins swimmers at one meet, even on different days, and nothing else", () => {
    const of = (n: number, times: RecapTime[]) => ({ swimmer: { id: n }, meets: meetsFor(times) });
    const shared = sharedMeets([
      of(1, [swim("50 FR SCY", 30, "2026-12-04", "Winter Champs"), swim("50 FR SCY", 31, "2026-11-01", "Fall Open")]),
      of(2, [swim("50 FR SCY", 32, "2026-12-06", "WINTER CHAMPS")]),
      of(3, [swim("50 FR SCY", 33, "2025-12-05", "Winter Champs")]),
    ]);
    assert.equal(shared.length, 1);
    assert.deepEqual([shared[0]!.slug, shared[0]!.endDate, shared[0]!.entries.map((e) => e.swimmer.id)], ["2026-12-04-winter-champs", "2026-12-06", [1, 2]]);
  });
});
