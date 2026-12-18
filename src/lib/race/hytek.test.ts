import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseHyTek } from "./hytek";
import { ageInYears } from "./privacy";

function record(fields: Record<number, string>): string {
  const chars = Array.from({ length: 160 }, () => " ");
  for (const [start, value] of Object.entries(fields)) {
    const index = Number(start) - 1;
    for (let offset = 0; offset < value.length && index + offset < 160; offset += 1) {
      chars[index + offset] = value[offset]!;
    }
  }
  return chars.join("");
}

function hy3Line(write: (put: (start: number, value: string) => void) => void): string {
  const chars = Array.from({ length: 128 }, () => " ");
  write((start, value) => {
    for (let offset = 0; offset < value.length && start + offset < 128; offset += 1) {
      chars[start + offset] = value[offset]!;
    }
  });
  return `${chars.join("")}00`;
}

describe("Hy-Tek and Meet Manager import", () => {
  it("reads an SDIF D0 result and cumulative G0 splits", () => {
    const d0 = record({
      1: "D0",
      3: "1",
      12: "Green, Madyson",
      56: "01132013",
      66: "F",
      68: " 100",
      72: "1",
      81: "01182026",
      116: "   58.42",
      124: "Y",
      131: " 4",
    });
    const g0 = record({
      1: "G0",
      16: "Green, Madyson",
      56: "1",
      57: " 2",
      59: "  50",
      63: "C",
      64: "   28.10",
      72: "   58.42",
    });
    const dq = record({
      1: "D0",
      12: "Green, Ava",
      56: "02012014",
      66: "F",
      68: " 100",
      72: "1",
      116: "DQ      ",
      124: "Y",
    });
    const meet = record({ 1: "B1", 12: "Winter Invite" });
    const relay = record({ 1: "E0", 12: "Green Machines" });
    const report = parseHyTek([meet, d0, g0, dq, relay].join("\n"), "meet.cl2");

    assert.equal(report.format, "sdif");
    assert.equal(report.swims.length, 1);
    const swim = report.swims[0]!;
    assert.equal(swim.firstName, "Madyson");
    assert.equal(swim.lastName, "Green");
    assert.equal(swim.timeInSeconds, 58.42);
    assert.equal(swim.course, "SCY");
    assert.equal(swim.stroke, "freestyle");
    assert.equal(swim.distance, 100);
    assert.equal(swim.lane, 4);
    assert.equal(swim.meetName, "Winter Invite");
    assert.equal(swim.date, "2026-01-18");
    assert.equal(swim.splits.length, 2);
    assert.equal(swim.splits[0]?.cumulativeSplitTime, 28.1);
    assert.equal(swim.splits[1]?.splitTime, 30.32);
    assert.equal(swim.splits[1]?.distance, 100);
    const expectedAge = ageInYears("2013-01-13");
    assert.equal(swim.age, expectedAge);
    assert.equal(swim.isMinor, (expectedAge ?? 99) < 18);
    assert.ok(report.warnings.some((warning) => warning.includes("Ava")));
    assert.ok(report.warnings.some((warning) => warning.includes("relay")));
    assert.ok(report.warnings[0]?.includes("Parsed 1 swim"));
  });

  it("reads Hy-Tek HY3 swimmers, results, and splits", () => {
    const swimmer = hy3Line((put) => {
      put(0, "D1");
      put(2, "F");
      put(3, "    7");
      put(8, "Green");
      put(28, "Madyson");
      put(88, "01132013");
      put(96, " 13");
    });
    const adult = hy3Line((put) => {
      put(0, "D1");
      put(2, "F");
      put(3, "    8");
      put(8, "Coach");
      put(28, "Alex");
      put(88, "01011990");
      put(96, " 36");
    });
    const text = [
      "B1Winter Invite",
      swimmer,
      "E1F    7   100A   65.45Y",
      "E2F    7   100A   58.42Y",
      "G1F    7   100A   28.10   58.42",
      adult,
      "E2F    8   50B   40.10Y",
      "F1F relay",
    ].join("\n");
    const report = parseHyTek(text, "results.hy3");
    assert.equal(report.format, "hy3");
    assert.equal(report.swims.length, 2);
    assert.equal(report.swims[0]?.firstName, "Madyson");
    assert.equal(report.swims[0]?.lastName, "Green");
    assert.equal(report.swims[0]?.timeInSeconds, 58.42);
    assert.equal(report.swims[0]?.stroke, "freestyle");
    assert.equal(report.swims[0]?.isMinor, true);
    assert.equal(report.swims[0]?.splits[1]?.splitTime, 30.32);
    assert.equal(report.swims[0]?.meetName, "Winter Invite");
    assert.equal(report.swims[1]?.stroke, "backstroke");
    assert.equal(report.swims[1]?.distance, 50);
    assert.equal(report.swims[1]?.isMinor, false);
    assert.ok(report.warnings.some((warning) => warning.includes("relay")));
  });

  it("reads Meet Manager results, splits, and non-times", () => {
    const text = `
Licensed to The Green Machines
Winter Invite
Event 5  Girls 100 Yard Freestyle
================================================================
    Name                    Age Team                 Finals Time
================================================================
  1 Green, Madyson            13 RACE                   58.42
      28.10    30.32
  2 Green, Lilly              11 RACE                 1:02.15
      29.80    32.35
 -- Green, Ava                 12 RACE                    NS
  4 Green, Sydney             14 RACE                 DQ
`;
    const report = parseHyTek(text, "results.txt");
    assert.equal(report.format, "meet-manager");
    assert.equal(report.swims.length, 2);
    assert.equal(report.swims[0]?.timeInSeconds, 58.42);
    assert.equal(report.swims[0]?.course, "SCY");
    assert.equal(report.swims[0]?.stroke, "freestyle");
    assert.equal(report.swims[0]?.age, 13);
    assert.equal(report.swims[0]?.isMinor, true);
    assert.equal(report.swims[0]?.splits[0]?.splitTime, 28.1);
    assert.equal(report.swims[0]?.splits[1]?.cumulativeSplitTime, 58.42);
    assert.equal(report.swims[1]?.timeInSeconds, 62.15);
    assert.ok(report.warnings.some((warning) => warning.includes("Ava") && warning.includes("NS")));
    assert.ok(report.warnings.some((warning) => warning.includes("Sydney") && warning.includes("DQ")));
  });

  it("reads Meet Manager HY3 finish times, dates, and does not borrow DQ splits", () => {
    const swimmer = hy3Line((put) => {
      put(0, "D1");
      put(8, "Green");
      put(28, "Madyson");
    });
    const result = (time: string, code: string, date: string) => {
      const chars = Array.from({ length: 130 }, () => " ");
      const shown = `${time.padStart(8, " ")}${code}`;
      "E2F".split("").forEach((ch, index) => {
        chars[index] = ch;
      });
      shown.split("").forEach((ch, index) => {
        chars[3 + index] = ch;
      });
      date.split("").forEach((ch, index) => {
        chars[87 + index] = ch;
      });
      return chars.join("");
    };
    const text = [
      "B1TCA PC November SC C/B/A+ Splash Down        Miwok",
      swimmer,
      "E1F  798GreenFG   100A   58.73Y",
      result("59.03", "Y", "11142026"),
      "G1F 2   27.88F 4   59.03",
      "E1F  798GreenFG   100B   70.00Y",
      result("94.82", "YQ", "11152026"),
      "G1F 2   46.45F 4   94.82",
      "H12JNon-continuous turning action",
      "E1F  798GreenFG   500A  345.81Y",
      result("348.24", "Y", "11142026"),
      "G1F 2   30.12F 4   64.10F 6   98.96F 8  134.63F10  170.14F12  205.79F14  242.04F16  278.30F18  314.78F20  348.24",
    ].join("\n");
    const report = parseHyTek(text, "splash.hy3");
    assert.equal(report.swims.length, 2);
    const hundred = report.swims[0]!;
    assert.equal(hundred.timeInSeconds, 59.03);
    assert.equal(hundred.date, "2026-11-14");
    assert.equal(hundred.distance, 100);
    assert.equal(hundred.stroke, "freestyle");
    assert.equal(hundred.splits.length, 2);
    assert.equal(hundred.splits[0]?.cumulativeSplitTime, 27.88);
    assert.equal(hundred.splits[1]?.distance, 100);
    assert.equal(hundred.meetName, "TCA PC November SC C/B/A+ Splash Down");
    const glued = parseHyTek(
      "B1Pacific Swimming SCY/LCM Senior Post NCS MeetMiwok                                        05102026\n" +
        text.split("\n").slice(1).join("\n"),
      "ncs.hy3"
    );
    assert.equal(glued.swims[0]?.meetName, "Pacific Swimming SCY/LCM Senior Post NCS Meet");
    const five = report.swims[1]!;
    assert.equal(five.distance, 500);
    assert.equal(five.timeInSeconds, 348.24);
    assert.equal(five.splits.length, 10);
    assert.equal(five.splits[9]?.cumulativeSplitTime, 348.24);
    assert.equal(five.splits[9]?.distance, 500);
  });

  it("ignores a DQ seed time and keeps the previous swim's splits", () => {
    const good = record({
      1: "D0",
      12: "Green, Madyson",
      68: " 100",
      72: "1",
      81: "11142026",
      116: "   59.03",
      124: "Y",
    });
    const goodSplits = record({
      1: "G0",
      16: "Green, Madyson",
      59: "  50",
      63: "C",
      64: "   27.88",
      72: "   59.03",
    });
    const dq = record({
      1: "D0",
      12: "Green, Madyson",
      68: " 100",
      72: "2",
      81: "11152026",
      89: "1:05.00",
      97: "Y",
      116: "DQY",
      124: "Y",
    });
    const dqSplits = record({
      1: "G0",
      16: "Green, Madyson",
      59: "  50",
      63: "C",
      64: "   46.45",
      72: " 1:34.82",
    });
    const report = parseHyTek([good, goodSplits, dq, dqSplits].join("\n"), "meet.cl2");
    assert.equal(report.swims.length, 1);
    assert.equal(report.swims[0]?.timeInSeconds, 59.03);
    assert.equal(report.swims[0]?.stroke, "freestyle");
    assert.equal(report.swims[0]?.splits.length, 2);
    assert.equal(report.swims[0]?.splits[0]?.cumulativeSplitTime, 27.88);
    assert.equal(report.swims[0]?.splits[1]?.cumulativeSplitTime, 59.03);
  });

  it("tells the user when a file is not Hy-Tek", () => {
    const report = parseHyTek("hello there\nthis is a note\n");
    assert.equal(report.swims.length, 0);
    assert.ok(report.errors.length > 0);
  });
});
