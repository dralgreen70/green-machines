import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseCsv, splitCsvLine } from "./csv";

const SAMPLE = `lane,name,event,course,stroke,time,splits,meet,date
4,Mady Green,100 Free,SCY,freestyle,58.42,28.10;30.32,Winter Invite,2026-01-18
5,"Green, Lilly",100 Free,SCY,freestyle,1:02.15,29.80|32.35,Winter Invite,2026-01-18
3,Sydney Green,100 Free,SCY,free,nope,,Winter Invite,2026-01-18
8,Ava Green,50 Free,SCY,freestyle,31.20,,Dual,2026-02-01
8,Second Ava,50 Free,SCY,freestyle,32.00,,Dual,2026-02-01
`;

describe("CSV import", () => {
  it("splits quoted commas", () => {
    assert.deepEqual(splitCsvLine('5,"Green, Lilly",58.42', ","), [
      "5",
      "Green, Lilly",
      "58.42",
    ]);
  });

  it("previews valid rows and reports bad times and duplicate lanes", () => {
    const report = parseCsv(SAMPLE);
    assert.equal(report.format, "csv");
    assert.equal(report.swims.length, 4);
    const mady = report.swims[0]!;
    assert.equal(mady.firstName, "Mady");
    assert.equal(mady.lastName, "Green");
    assert.equal(mady.lane, 4);
    assert.equal(mady.timeInSeconds, 58.42);
    assert.equal(mady.splits[1]?.cumulativeSplitTime, 58.42);
    assert.equal(mady.isMinor, true);
    assert.equal(mady.course, "SCY");

    const lilly = report.swims[1]!;
    assert.equal(lilly.firstName, "Lilly");
    assert.equal(lilly.lastName, "Green");
    assert.equal(lilly.timeInSeconds, 62.15);

    assert.ok(report.errors.some((error) => error.includes("Row 4")));
    assert.ok(report.warnings.some((warning) => warning.includes("lane 8")));
    assert.ok(report.warnings[0]?.includes("Ready to import 4"));
  });

  it("accepts tab-separated headers and rejects a file with no header", () => {
    const tabs = parseCsv("name\ttime\nJordan P.\t55.00\n");
    assert.equal(tabs.swims.length, 1);
    assert.equal(tabs.swims[0]?.timeInSeconds, 55);

    const missing = parseCsv("4,Mady,58.42\n");
    assert.equal(missing.swims.length, 0);
    assert.ok(missing.errors[0]?.includes("column names"));
  });

  it("rejects an out-of-range lane", () => {
    const report = parseCsv("name,time,lane\nMady Green,30.00,12\n");
    assert.equal(report.swims.length, 0);
    assert.ok(report.errors[0]?.includes("lane"));
  });
});
