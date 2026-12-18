import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { collapseRounds } from "./dedupe";
import { linesFromItems, normalizePdfText, swimsFromResultLines, type PdfTextItem } from "./pdf-results";
import { meetsFromFeed, monthWindows, pdfFromMeet } from "./ntswim";
import type { TrackedSwimmer } from "./types";

const roster: TrackedSwimmer[] = [
  { id: 3, firstName: "Sydney", lastName: "Steiger", clubs: ["race"] },
  { id: 2, firstName: "Lilly", lastName: "Green" },
];

const meet = {
  name: "NTSI Short Course AG Championships",
  start: "2026-12-04",
  end: "2026-12-06",
  course: "SCY" as const,
  source: "north-texas",
};

function item(str: string, x: number, y: number, width = str.length * 5): PdfTextItem {
  return { str, x, y, width };
}

describe("North Texas PDF results", () => {
  it("splits a two-column page and keeps each swimmer's own time and splits", () => {
    const items: PdfTextItem[] = [
      item("Event", 18, 700, 30),
      item("21 Girls 13-14 100 Yard Freestyle", 50, 700, 180),
      item("Event", 310, 700, 30),
      item("22 Boys 13-14 100 Yard Freestyle", 342, 700, 180),
      item("10", 20, 500, 12),
      item("Peng, Eddie Z", 40, 500, 80),
      item("10", 140, 500, 12),
      item("IRON-NT", 160, 500, 40),
      item("1:18.29", 230, 500, 40),
      item("5", 320, 500, 10),
      item("Steiger, Sydney B", 336, 500, 90),
      item("14", 440, 500, 12),
      item("RACE-NT", 460, 500, 40),
      item("1:00.85", 520, 500, 40),
      item("37.89", 40, 488, 28),
      item("40.40", 80, 488, 28),
      item("29.81", 336, 488, 28),
      item("31.04", 376, 488, 28),
    ];
    const built = linesFromItems(items);
    assert.ok(built.split != null && built.split > 280);
    const text = built.lines.join("\n");
    assert.match(text, /Peng, Eddie Z 10 IRON-NT 1:18\.29/);
    assert.match(text, /Steiger, Sydney B 14 RACE-NT 1:00\.85/);
    const left = built.lines.findIndex((line) => line.includes("Peng"));
    const right = built.lines.findIndex((line) => line.includes("Steiger"));
    assert.ok(left >= 0 && right > left, "left column is read before the right column");
    const swims = swimsFromResultLines(built.lines, meet, roster);
    assert.equal(swims.length, 1);
    assert.equal(swims[0]?.eventName, "100 FR SCY");
    assert.equal(swims[0]?.timeInSeconds, 60.85);
    assert.equal(swims[0]?.date, "2026-12-04");
    assert.equal(swims[0]?.meetEnd, "2026-12-06");
    assert.equal(swims[0]?.team, "RACE-NT");
    assert.equal(swims[0]?.splits.length, 2);
    assert.equal(swims[0]?.splits[0]?.splitTime, 29.81);
    assert.equal(swims[0]?.splits[1]?.cumulativeSplitTime, 60.85);
    assert.equal(swims[0]?.splits[1]?.distance, 100);
  });

  it("reads inline splits, prefers finals, and skips DQ, relays, and the fl ligature", () => {
    assert.equal(normalizePdfText("200 Yard Butter\u03D0ly"), "200 Yard Butterfly");
    const lines = [
      "Event 7 Girls 13-14 200 Yard Butterfly",
      "Preliminaries",
      "3 Steiger, Sydney B 14 RACE-NT 2:16.40",
      "30.10 34.20 36.10 36.00",
      "A - Final",
      "1 Steiger, Sydney B 14 RACE-NT 2:14.18 30.02 33.90 35.40 34.86",
      "4 Other, Swimmer 14 RACE-NT DQ",
      "Event 1 Girls 13-14 200 Yard Medley Relay",
      "1 Steiger, Sydney B 14 RACE-NT 1:55.00",
      "Event 30 Girls 13-14 50 Yard Freestyle",
      "12 Lilly, Ann 12 RACE-NT 30.12",
      "8 Green, Lilly 11 RACE-NT 29.40",
    ];
    const swims = collapseRounds(swimsFromResultLines(lines, meet, roster));
    const fly = swims.find((swim) => swim.eventName === "200 FL SCY");
    assert.equal(fly?.timeInSeconds, 134.18);
    assert.equal(fly?.round, "final");
    assert.equal(fly?.splits.length, 4);
    assert.equal(fly?.splits[3]?.cumulativeSplitTime, 134.18);
    assert.equal(swims.some((swim) => swim.eventName.includes("IM") || swim.meetName.includes("Relay")), false);
    const lilly = swims.find((swim) => swim.swimmer.id === 2);
    assert.equal(lilly?.eventName, "50 FR SCY");
    assert.equal(lilly?.timeInSeconds, 29.4);
    assert.equal(lilly?.splits.length, 0);
  });

  it("keeps this swimmer's splits when the other column is interleaved", () => {
    const lines = [
      "Event 18 Girls 13-14 100 Yard Freestyle",
      "A - Final",
      "8 Steiger, Sydney B 14 RACE-NT 55.23",
      "14 Kelly, Brynli D",
      "26.73 28.50",
      "26.97",
      "9 Thompson, Erica C 13 RACE-NT 55.46",
      "Event 24 Girls 13-14 500 Yard Freestyle",
      "4 Steiger, Sydney B 14 RACE-NT 5:16.33",
      "29.98",
      "28.23 31.11 31.81 32.20",
      "34.10",
      "31.80 31.89 32.21 32.61",
      "34.58",
      "32.45 32.02",
      "5 Brimage, Kenna M 14 LAC-NT 5:16.54",
    ];
    const swims = swimsFromResultLines(lines, meet, roster);
    const hundred = swims.find((swim) => swim.eventName === "100 FR SCY");
    assert.equal(hundred?.timeInSeconds, 55.23);
    assert.equal(hundred?.splits.length, 2);
    assert.equal(hundred?.splits[0]?.splitTime, 26.73);
    assert.equal(hundred?.splits[1]?.cumulativeSplitTime, 55.23);
    const five = swims.find((swim) => swim.eventName === "500 FR SCY");
    assert.equal(five?.timeInSeconds, 316.33);
    assert.equal(five?.splits.length, 10);
    assert.equal(five?.splits[9]?.distance, 500);
    assert.equal(five?.splits[9]?.cumulativeSplitTime, 316.33);
  });

  it("finds PDF result links and chunks the meet feed under five months", () => {
    const windows = monthWindows("2026-01-01", "2026-12-18");
    assert.ok(windows.length >= 4);
    assert.ok(windows.every((window) => Date.parse(window.end) - Date.parse(window.start) < 1000 * 60 * 60 * 24 * 150));
    const field = "pdf-field";
    const link = pdfFromMeet(
      { customFields: [{ fieldId: field, value: { url: "https://cdn.filestackcontent.com/abc", name: "AG Champs" } }] },
      field
    );
    assert.equal(link?.url, "https://cdn.filestackcontent.com/abc");
    const meets = meetsFromFeed(
      [
        {
          superTeamMeetId: "m1",
          userTitle: "NTSI Short Course AG Championships",
          startDateTime: "2026-12-04T18:00:00.000Z",
          endDateTime: "2026-12-06T23:00:00.000Z",
          course: "SCY",
          customFields: [{ fieldId: field, value: { url: "https://cdn.filestackcontent.com/abc", name: "results" } }],
        },
        {
          superTeamMeetId: "m2",
          userTitle: "No results yet",
          startDateTime: "2026-12-11T18:00:00.000Z",
          course: "SCY",
          customFields: [],
        },
      ],
      field
    );
    assert.equal(meets.length, 1);
    assert.equal(meets[0]?.start, "2026-12-04");
    assert.equal(meets[0]?.end, "2026-12-06");
    assert.equal(meets[0]?.name, "NTSI Short Course AG Championships");
  });
});
