import test from "node:test";
import assert from "node:assert/strict";
import { readTime, screenshotToSwims, SCREENSHOT_SCHEMA } from "./screenshot";
import { matchRoster, athletesIn, toUploadSwim, validateUploadSwim } from "./plan";

test("readTime reads swim times and refuses everything else", () => {
  assert.equal(readTime("32.15"), 32.15);
  assert.equal(readTime("1:05.32"), 65.32);
  assert.equal(readTime("10:21.4"), 621.4);
  assert.equal(readTime("1:05.32Y"), 65.32);
  assert.equal(readTime("29.88 q"), 29.88);
  assert.equal(readTime("DQ"), null);
  assert.equal(readTime("NS"), null);
  assert.equal(readTime("1:75.00"), null);
  assert.equal(readTime(""), null);
});

const row = {
  firstName: "Lilly",
  lastName: "Green",
  distance: 100,
  stroke: "freestyle",
  course: "SCY",
  time: "1:05.32",
  date: "2026-02-21",
  meetName: "2026-NT Spring Fling",
  splits: [{ distance: 50, time: "31.20" }],
};

test("screenshot rows become swims the upload flow accepts", () => {
  const { swims, dropped, problem } = screenshotToSwims({ swims: [row], problem: "" });
  assert.equal(dropped, 0);
  assert.equal(problem, "");
  assert.equal(swims.length, 1);
  assert.deepEqual(swims[0].splits, [
    { distance: 50, splitTime: 31.2, cumulativeSplitTime: 31.2 },
    { distance: 100, splitTime: 34.12, cumulativeSplitTime: 65.32 },
  ]);
  const upload = toUploadSwim(swims[0], { meetName: "", date: "" });
  assert.ok(upload);
  assert.equal(upload.eventName, "100 FR SCY");
  assert.deepEqual(validateUploadSwim(upload), upload);

  const matched = matchRoster([{ id: 7, firstName: "Lilly", lastName: "Green" }], athletesIn(swims));
  assert.deepEqual(matched.get(7), ["green|lilly"]);
});

test("unclear rows are dropped, repeats folded, bad splits ignored", () => {
  const { swims, dropped } = screenshotToSwims({
    swims: [
      row,
      { ...row }, // same swim in two screenshots
      { ...row, time: "DQ" },
      { ...row, distance: 75 },
      { ...row, stroke: "relay" },
      { ...row, firstName: "" },
      { ...row, distance: 50, time: "3.10" }, // faster than possible
      { ...row, distance: 200, time: "2:20.00", splits: [{ distance: 100, time: "1:20.00" }, { distance: 50, time: "1:30.00" }] },
    ],
    problem: "",
  });
  assert.equal(swims.length, 2);
  assert.equal(dropped, 5);
  assert.deepEqual(swims[1].splits, [], "splits that go backwards are not trusted");
});

test("missing meet info is left for the parent to fill in", () => {
  const { swims } = screenshotToSwims({ swims: [{ ...row, date: "Feb 21", meetName: "" }], problem: "" });
  assert.equal(swims[0].date, "");
  assert.equal(toUploadSwim(swims[0], { meetName: "", date: "" }), null);
  assert.ok(toUploadSwim(swims[0], { meetName: "Spring Fling", date: "2026-02-21" }));
});

test("a non-results picture passes the reason through", () => {
  const out = screenshotToSwims({ swims: [], problem: "This looks like a heat sheet, not results." });
  assert.equal(out.swims.length, 0);
  assert.match(out.problem, /heat sheet/);
  assert.equal(screenshotToSwims(null).swims.length, 0);
  assert.equal(screenshotToSwims("nonsense").swims.length, 0);
});

test("schema requires every field (structured outputs)", () => {
  const item = SCREENSHOT_SCHEMA.properties.swims.items;
  assert.deepEqual([...item.required].sort(), Object.keys(item.properties).sort());
  assert.equal(item.additionalProperties, false);
});
