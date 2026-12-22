import assert from "node:assert/strict";
import { test } from "node:test";
import { claimStatus, matchTypedName, parseClaim } from "./claims";

const roster = [
  { id: 1, firstName: "Averylynn", lastName: "O'Test" },
  { id: 2, firstName: "Avery", lastName: "O'Test" },
  { id: 3, firstName: "Avery", lastName: "Other" },
];
const ids = (firstName: string, lastName: string) => matchTypedName({ firstName, lastName }, roster).map((s) => s.id);

test("a typed full name finds the swimmer, short forms included", () => {
  assert.deepEqual(ids("avery", "otest"), [2, 1]);
  assert.deepEqual(ids("Averylynn", "O'Test"), [1, 2]);
});

test("part of a name finds nobody", () => {
  assert.deepEqual(ids("Avery", "O"), []);
  assert.deepEqual(ids("Av", "O'Test"), []);
  assert.deepEqual(ids("Sam", "O'Test"), []);
});

test("claims round-trip and other statuses are left alone", () => {
  assert.deepEqual(parseClaim(claimStatus(5, 12)), { userId: 5, swimmerId: 12 });
  for (const status of ["pending", "synced", "claim:", "claim:5", "claim:5:x"]) assert.equal(parseClaim(status), null);
});
