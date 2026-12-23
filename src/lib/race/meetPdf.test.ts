import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { linesFromItems, parseMeetPdf, parseResultLines, splitsFor, swimsFromPdfLines } from "./meetPdf";

describe("results PDFs people upload", () => {
  const lines = [
    "Blue Fin Swim Club HY-TEK's MEET MANAGER 8.0 - 9:14 PM 11/15/2026 Page 1",
    "Fall Open - 11/14/2026 to 11/15/2026",
    "Results",
    "Event 12 Girls 11-12 100 Yard Freestyle",
    "Name Age Team Seed Time Finals Time Points",
    "1 Lane, Avery 12 Blue Fin Swim Club-PC 1:01.20 59.03 A 20",
    "28.20 59.03 (30.83)",
    "2 Reed, Sam J 11 RED-PC NT 1:02.45 17",
    "30.10 32.35",
    "--- Fox, Riley 12 RED-PC 1:01.00 DQ",
    "--- Moss, Jo 12 RED-PC 1:05.00 X1:04.10",
    "(Event 13 Boys 13-14 50 Meter Butterfly)",
    "1 Park, Theo 14 BLUE 31.44 30.98*",
  ];

  it("reads times, seeds, splits and the meet from common layouts", () => {
    const { swims, warnings } = swimsFromPdfLines(lines);
    assert.deepEqual(
      swims.map((s) => [s.lastName, s.age, s.distance, s.stroke, s.timeInSeconds, s.splits.length]),
      [["Lane", 12, 100, "freestyle", 59.03, 2], ["Reed", 11, 100, "freestyle", 62.45, 2], ["Park", 14, 50, "butterfly", 30.98, 0]]
    );
    assert.equal(swims[0]!.splits[1]!.splitTime, 30.83);
    assert.deepEqual([swims[0]!.meetName, swims[0]!.date], ["Fall Open", "2026-11-14"]);
    assert.equal(warnings.length, 1);
  });

  it("tells two columns apart when a PDF stores whole phrases", () => {
    const at = (str: string, x: number, y: number) => ({ str, x, y, width: 200 });
    const { lines: read } = linesFromItems([
      at("Event 1 Girls 100 Yard Freestyle", 22, 741), at("Event 2 Girls 50 Yard Backstroke", 247, 741),
      at("1 Lane, Avery 12 BLUE 59.03", 22, 717), at("1 Lane, Avery 12 BLUE 35.10", 247, 717),
    ]);
    assert.deepEqual(read, ["Event 1 Girls 100 Yard Freestyle", "1 Lane, Avery 12 BLUE 59.03", "Event 2 Girls 50 Yard Backstroke", "1 Lane, Avery 12 BLUE 35.10"]);
  });

  it("keeps the strict reader the sync uses as it was", () => {
    assert.equal(parseResultLines(lines, "SCY").some((d) => d.lastName === "Reed"), false);
  });

  it("drops splits that don't reach the finish", () => {
    const [draft] = parseResultLines(["Event 1 Girls 100 Yard Freestyle", "1 Lane, Avery 12 BLUE 1:00.00", "28.20 57.00 (28.80)"], "SCY", true);
    assert.deepEqual(splitsFor(draft!), []);
  });

  it("explains a file it can't use", async () => {
    assert.match(swimsFromPdfLines([]).errors[0]!, /picture/);
    assert.match(swimsFromPdfLines(["Psych Sheet", "nothing"]).errors[0]!, /before the meet/);
    assert.match(swimsFromPdfLines(["Team newsletter"]).errors[0]!, /layout/);
    assert.match((await parseMeetPdf(new TextEncoder().encode("%PDF-1.4 broken"))).errors[0]!, /couldn't open|picture/);
  });
});
