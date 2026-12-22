import assert from "node:assert/strict";
import { test } from "node:test";
import { publicSwimmer, studioName } from "./privacy";

const minor = { id: 7, firstName: "Avery", lastName: "Testname", isMinor: true, visibility: "private" };

test("the public never receives a minor's full name", () => {
  for (const visibility of ["private", "team", "public"]) {
    const shown = publicSwimmer({ ...minor, visibility });
    assert.equal(shown.displayName, "Avery T.");
    assert.ok(!JSON.stringify(shown).includes("Testname"));
    assert.ok(!("firstName" in shown) && !("lastName" in shown));
  }
  // Unknown age, or a birth date that contradicts the flag, still counts as a minor.
  assert.ok(!("lastName" in publicSwimmer({ id: 1, firstName: "A", lastName: "Bee", visibility: "public" })));
  const dateOfBirth = new Date(Date.now() - 12 * 365 * 86_400_000);
  assert.ok(!("lastName" in publicSwimmer({ ...minor, isMinor: false, visibility: "public", dateOfBirth })));
});

test("a birth date is never passed along", () => {
  assert.ok(!("dateOfBirth" in publicSwimmer({ ...minor, dateOfBirth: new Date() }, { family: true })));
});

test("a swimmer's own family sees the full name", () => {
  assert.equal(publicSwimmer(minor, { family: true }).lastName, "Testname");
});

test("adults who chose a public profile are spelled out", () => {
  assert.equal(publicSwimmer({ ...minor, isMinor: false, visibility: "public" }).lastName, "Testname");
});

test("the studio works from a display name", () => {
  assert.deepEqual(studioName({ displayName: "Mary Ann T." }), { firstName: "Mary Ann", lastName: "T." });
  assert.deepEqual(studioName({ displayName: "Avery" }), { firstName: "Avery", lastName: "" });
  assert.deepEqual(studioName({ displayName: "Avery T.", firstName: "Avery", lastName: "Testname" }), { firstName: "Avery", lastName: "Testname" });
});
