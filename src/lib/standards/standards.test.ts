import assert from "node:assert/strict";
import { test } from "node:test";
import { ageGroupFor, ageOn, allStandards, cutCallout, nextCut, standardsFor, type CutEvent } from "./index";

const free100: CutEvent = { table: "girls", ageGroup: "13-14", course: "SCY", distance: 100, stroke: "freestyle" };

test("every published row has even steps, so a mistyped digit fails", () => {
  const all = allStandards();
  assert.equal(all.length, 428);
  for (const { key, times } of all) {
    assert.equal(times.length, 6, key);
    const [B, BB, A, AA, AAA, AAAA] = times as [number, number, number, number, number, number];
    assert.ok(times.every((t, i) => i === 0 || t < times[i - 1]!), `${key} gets faster`);
    assert.ok(times.every((t) => Math.round(t * 100) % 10 === 9), `${key} ends in 9`);
    assert.ok(Math.abs(B - BB - (BB - A)) < 0.115, `${key}: B, BB, A`);
    assert.ok(Math.abs(A - AA - (AA - AAA)) < 0.115, `${key}: A, AA, AAA`);
    assert.ok(Math.abs(AA - AAA - (AAA - AAAA)) < 0.115, `${key}: AA, AAA, AAAA`);
  }
});

test("older groups are never slower in the same event", () => {
  const order = ["10U", "11-12", "13-14", "15-16", "17-18"];
  const byKey = new Map(allStandards().map((r) => [r.key, r.times]));
  for (const [key, times] of byKey) {
    const [course, age, ...rest] = key.split(" ");
    const older = byKey.get([course, order[order.indexOf(age!) + 1], ...rest].join(" "));
    older?.forEach((t, i) => assert.ok(t <= times[i]!, `${key} at ${i}`));
  }
});

test("matches the published numbers", () => {
  // USA Swimming 2024-2028: 15-16 boys 100 free SCY AA.
  assert.equal(standardsFor({ ...free100, table: "boys", ageGroup: "15-16" })![3]!.time, 50.99);
  assert.equal(standardsFor({ ...free100, ageGroup: "10U", course: "LCM", stroke: "im", distance: 200 })![0]!.time, 255.69);
});

test("finds the next cut and how far away it is", () => {
  const cut = nextCut(free100, 61.31)!;
  assert.deepEqual(cut, { level: "A", time: 60.89, gap: 0.42, has: "BB" });
  assert.equal(cutCallout(cut), "0.42s to A Cut");
  assert.equal(nextCut(free100, 90)!.level, "B");
  assert.equal(nextCut(free100, 90)!.has, null);
});

test("matching a cut makes it; a hundredth slower doesn't", () => {
  assert.equal(nextCut(free100, 60.89)!.level, "AA");
  assert.deepEqual(nextCut(free100, 60.9), { level: "A", time: 60.89, gap: 0.01, has: "BB" });
  assert.equal(nextCut(free100, 53.29), null);
});

test("events without standards say so", () => {
  assert.equal(nextCut({ ...free100, distance: 100, stroke: "im" }, 70), null);
  assert.equal(standardsFor({ ...free100, distance: 75 }), null);
});

test("ages and groups", () => {
  assert.deepEqual([6, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19].map(ageGroupFor), [
    "10U", "10U", "11-12", "11-12", "13-14", "13-14", "15-16", "15-16", "17-18", "17-18", null,
  ]);
  const birth = { month: 6, year: 2012 };
  assert.equal(ageOn(birth, "2026-05-31"), 13);
  assert.equal(ageOn(birth, "2026-06-01"), 14);
});
