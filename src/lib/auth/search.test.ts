import assert from "node:assert/strict";
import { test } from "node:test";
import { oldEnough } from "./age";
import { searchMatches } from "./search";

const swimmer = { firstName: "Averylynn", lastName: "Van Test" };

test("search finds first names, initials and exact full names", () => {
  for (const q of ["av", "Avery", "averylynn", "Avery V", "Avery V.", "Averylynn Van Test", "avery vantest"]) {
    assert.equal(searchMatches(q, swimmer), true, q);
  }
  assert.equal(searchMatches("Mary Ann", { firstName: "Mary Ann", lastName: "Test" }), true);
  assert.equal(searchMatches("Madyson T", { firstName: "Mady", lastName: "Test" }), true);
});

test("a last name alone or in part finds nobody", () => {
  for (const q of ["", "a", "Van Test", "Avery Va", "Avery Van", "Avery Vantes", "Avery X"]) {
    assert.equal(searchMatches(q, swimmer), false, q);
  }
});

test("accounts start at 13", () => {
  const now = new Date("2026-12-21T12:00:00Z");
  assert.equal(oldEnough(11, 2013, now), true);
  // Turns 13 this month: we can't tell yet, so not until next month.
  assert.equal(oldEnough(12, 2013, now), false);
  assert.equal(oldEnough(1, 2014, now), false);
  assert.equal(oldEnough(5, 1988, now), true);
  for (const [m, y] of [[0, 2000], [13, 2000], [1, 2030], [1, 1800], [undefined, 2000], ["x", "y"]]) {
    assert.equal(oldEnough(m, y, now), null);
  }
});
