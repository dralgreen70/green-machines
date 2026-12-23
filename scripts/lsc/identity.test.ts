import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseHyTek } from "../../src/lib/race/hytek";
import { identify, learnClub, teamMatches } from "./matcher";
import { readersFor } from "./state";
import { sortSwims } from "./sync-lsc";
import type { LscSwim, TrackedSwimmer } from "./types";

const avery: TrackedSwimmer = { id: 1, firstName: "Avery", lastName: "Lane", clubs: ["BLUE"], birth: { month: 6, year: 2013 } };
const on = (team: string | undefined, age: number | undefined, date = "2026-11-14") => ({ team, age, date });

function swim(swimmer: TrackedSwimmer, team: string | undefined, age?: number): LscSwim {
  return {
    swimmer, team, age, eventName: "100 FR SCY", timeInSeconds: 60, date: "2026-11-14", meetName: "Fall Open",
    course: "SCY", splits: [], round: "", source: "test",
  };
}

describe("whose results are these", () => {
  it("goes by team and age, not just the name", () => {
    assert.equal(identify(avery, on("BLUE-PC", 13)), "ours");
    assert.equal(identify(avery, on(undefined, 13)), "ours");
    assert.equal(identify(avery, on("UNAT", 13)), "ours");
    assert.equal(identify(avery, on("RED", 13)), "ask");
    assert.equal(identify(avery, on(undefined, 14)), "ask");
    // Their own team lists a slightly different age: still them.
    assert.equal(identify(avery, on("BLUE", 12)), "ours");
    assert.equal(identify(avery, on("BLUE", 16)), "no");
    assert.equal(identify(avery, on("RED", 9)), "no");
  });

  it("allows either age during the birthday month", () => {
    const loose = { ...avery, clubs: [] };
    assert.equal(identify(loose, on("RED", 12, "2026-06-05")), "ours");
    assert.equal(identify(loose, on("RED", 13, "2026-06-05")), "ours");
    assert.equal(identify(loose, on("RED", 12, "2026-07-05")), "ask");
  });

  it("does not mistake one team's code for part of another's name", () => {
    assert.equal(teamMatches("Terrace Aquatics", ["race"]), false);
    assert.equal(teamMatches("RACE-NT", ["race"]), true);
    assert.equal(teamMatches("Thunder Coast Aquatics", ["Thunder Coast"]), true);
  });

  it("learns the team when there is only one, and asks when there are two", () => {
    assert.deepEqual(learnClub([{ team: "BLUE-PC" }, { team: "BLUE" }, { team: "UN" }]), { club: "BLUE", mixed: false });
    assert.equal(learnClub([{ team: "BLUE" }, { team: "RED" }]).mixed, true);
    const fresh: TrackedSwimmer = { id: 2, firstName: "Sam", lastName: "Reed" };
    const learned = new Map<number, string>();
    assert.equal(sortSwims([swim(fresh, "BLUE"), swim(fresh, "BLUE")], learned).ours.length, 2);
    assert.equal(learned.get(2), "BLUE");
    const mixed = sortSwims([swim(fresh, "BLUE"), swim(fresh, "RED")]);
    assert.deepEqual([mixed.ours.length, mixed.ask.length], [0, 2]);
  });

  it("reads team codes and names from Hy-Tek files", () => {
    const put = (length: number, fields: Array<[number, string]>) => {
      const chars = Array.from({ length }, () => " ");
      for (const [at, text] of fields) [...text].forEach((c, i) => (chars[at + i] = c));
      return chars.join("");
    };
    const hy3 = [
      put(60, [[0, "C1"], [2, "BLUE"], [7, "Blue Fin Swim Club"]]),
      put(110, [[0, "D1F"], [8, "Lane"], [28, "Avery"], [88, "06012013"], [97, "13"]]),
      put(130, [[0, "E1F"], [20, "100A"], [30, "58.73Y"]]),
      put(130, [[0, "E2F   59.03Y"], [87, "11142026"]]),
    ].join("\n");
    const [first] = parseHyTek(hy3, "x.hy3").swims;
    assert.deepEqual([first?.team, first?.teamName, first?.age], ["BLUE", "Blue Fin Swim Club", 13]);
  });
});

describe("which files to read", () => {
  const now = new Date("2026-12-22T12:00:00Z");
  const settled = { swimmer: avery, upToDate: new Set(["ohio"]) };
  const fresh = { swimmer: { id: 2, firstName: "Sam", lastName: "Reed" }, upToDate: new Set<string>() };

  it("skips old files already read, except for a swimmer who needs them all", () => {
    const done = new Set(["old", "recent"]);
    assert.deepEqual(readersFor([settled], "ohio", done, now)("old", "2026-11-15"), []);
    assert.equal(readersFor([settled], "ohio", done, now)("recent", "2026-12-20").length, 1);
    assert.equal(readersFor([settled], "ohio", done, now)("new", "2026-11-15").length, 1);
    assert.deepEqual(readersFor([settled, fresh], "ohio", done, now)("old", "2026-11-15").map((s) => s.id), [2]);
    // Caught up on one site says nothing about another.
    assert.equal(readersFor([settled], "pacific", done, now)("old", "2026-11-15").length, 1);
    assert.equal(readersFor([settled], "ohio", null, now)("old", "2026-11-15").length, 1);
  });
});
