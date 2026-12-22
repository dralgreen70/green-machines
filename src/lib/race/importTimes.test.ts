import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSwim, parseAnyTimes, readDate, withCourse } from "./importTimes";
import { validateUploadSwim, toUploadSwim } from "../uploads/plan";
import type { ParsedSwim } from "./types";

const brief = (swims: ParsedSwim[]) =>
  swims.map((s) => `${[s.firstName, s.lastName].filter(Boolean).join(" ")}|${s.eventName}|${s.timeInSeconds}|${s.date}|${s.meetName}`);

/* Copied from a swimmer's times page on SwimCloud: tabs between cells, no name column. */
const SWIMCLOUD = `Event\tTime\tImprovement\tMeet\tDate
50 Y Free\t27.14\t-0.42\tTurkey Splash Invite\tNov 14–16, 2025
100 Y Free\t58.42\t–1.6%\tTurkey Splash Invite\tNov 14–16, 2025
100 L Back\t1:14.08\t\tSummer Champs\tJul 24-27, 2025
200 Y IM\t2:28.91\t+0.77\tFall Classic\tOct 4, 2025`;

/* Copied from a swimmer's page in Meet Mobile: headings, then rounds. */
const MEET_MOBILE = `Avery Thompson
14 · Lakeside Aquatics
Winter Finals
Dec 12 - 14, 2025
#12 Girls 13-14 100 Yard Freestyle
Prelims  59.03  4
Finals  58.42  2
28.10  30.32
#24 Girls 13-14 200 Yard IM
Finals  2:28.91  6
#30 Girls 13-14 200 Yard Medley Relay
Finals  1:58.20
#36 Girls 13-14 50 Yard Butterfly
Finals  DQ`;

/* A family's own sheet, no headings, copied from Google Sheets. */
const SHEET = `Avery Thompson\t100 Free\t1:02.15\t3/8/2025\tSpring Champs\tSCY
Thompson, Blake\t50 Fly LCM\t33.07\t6/21/25\tSummer Open`;

test("reads times copied from SwimCloud, leaving out the improvement", () => {
  const report = parseAnyTimes(SWIMCLOUD);
  assert.equal(report.format, "pasted");
  assert.deepEqual(brief(report.swims), [
    "|50 Freestyle SCY|27.14|2025-11-14|Turkey Splash Invite",
    "|100 Freestyle SCY|58.42|2025-11-14|Turkey Splash Invite",
    "|100 Backstroke LCM|74.08|2025-07-24|Summer Champs",
    "|200 IM SCY|148.91|2025-10-04|Fall Classic",
  ]);
  assert.deepEqual(checkSwim(report.swims[0]!, new Date("2026-01-01")).problems, ["Needs a name"]);
});

test("reads a swimmer's page copied from Meet Mobile, with splits, and skips relays and DQs", () => {
  const report = parseAnyTimes(MEET_MOBILE);
  assert.deepEqual(brief(report.swims), [
    "Avery Thompson|100 Freestyle SCY|59.03|2025-12-12|Winter Finals",
    "Avery Thompson|100 Freestyle SCY|58.42|2025-12-12|Winter Finals",
    "Avery Thompson|200 IM SCY|148.91|2025-12-12|Winter Finals",
  ]);
  assert.deepEqual(report.swims[1]!.splits.map((s) => s.cumulativeSplitTime), [28.1, 58.42]);
  assert.ok(report.warnings.some((w) => /relay/i.test(w)));
  assert.ok(report.warnings.some((w) => /DQ/.test(w)));
});

test("reads rows from a spreadsheet with no headings", () => {
  assert.deepEqual(brief(parseAnyTimes(SHEET).swims), [
    "Avery Thompson|100 Freestyle SCY|62.15|2025-03-08|Spring Champs",
    "Blake Thompson|50 Butterfly LCM|33.07|2025-06-21|Summer Open",
  ]);
});

test("reads plain typed lines", () => {
  const report = parseAnyTimes("100 free 58.42\n200 IM 2:28.91Y\n50 breast  41.20L");
  assert.deepEqual(report.swims.map((s) => [s.eventName, s.timeInSeconds, s.courseGuessed ?? false]), [
    ["100 Freestyle SCY", 58.42, true],
    ["200 IM SCY", 148.91, false],
    ["50 Breaststroke LCM", 41.2, false],
  ]);
  assert.ok(checkSwim(report.swims[0]!).notes.includes("Course not given, so yards"));
  assert.equal(withCourse(report.swims[0]!, "LCM").eventName, "100 Freestyle LCM");
});

test("meters without a pool is a guess, and says so", () => {
  const [swim] = parseAnyTimes("Avery Thompson\t100 Meter Freestyle\t1:02.10").swims;
  assert.equal(swim!.course, "LCM");
  assert.ok(checkSwim(swim!).notes.some((n) => /long course/.test(n)));
  assert.ok(checkSwim(parseAnyTimes("name,event,time\nAvery T,100 Free,58.42").swims[0]!).notes.includes("Course not given, so yards"));
});

test("takes a time with its splits on one line, and the final over the seed", () => {
  const [a, b] = parseAnyTimes("100 Y Free  58.42  28.10  30.32\n100 Y Back  1:10.00  1:08.55").swims;
  assert.equal(a!.timeInSeconds, 58.42);
  assert.equal(a!.splits.length, 2);
  assert.equal(b!.timeInSeconds, 68.55);
});

test("a CSV with headings keeps its own reader, with dates tidied", () => {
  const report = parseAnyTimes(`Swimmer,Event,Course,Time,Meet,Date\n"Thompson, Avery",100 Free,SCY,58.42,"Winter Finals, Day 2",12/13/2025\nBlake Thompson,50 Fly,LCM,33.07,Open,someday\n`, "times.csv");
  assert.equal(report.format, "csv");
  assert.deepEqual(report.swims.map((s) => [s.firstName, s.meetName, s.date]), [["Avery", "Winter Finals, Day 2", "2025-12-13"], ["Blake", "Open", ""]]);
  assert.ok(checkSwim(report.swims[1]!).notes.includes("No date"));
});

function columns(fields: Record<number, string>): string {
  const chars = Array.from({ length: 160 }, () => " ");
  for (const [start, value] of Object.entries(fields)) [...value].forEach((c, i) => (chars[Number(start) - 1 + i] = c));
  return chars.join("");
}

test("Hy-Tek files work through the same box, pasted or uploaded", () => {
  const sd3 = [
    columns({ 1: "B1", 12: "Winter Finals" }),
    columns({ 1: "D0", 3: "1", 12: "Thompson, Avery", 56: "01132012", 66: "F", 68: " 100", 72: "1", 81: "12132025", 116: "   58.42", 124: "Y", 131: " 4" }),
  ].join("\r\n");
  for (const [text, file] of [[sd3, "results.sd3"], [sd3, "results.cl2"], [sd3, ""]] as const) {
    const report = parseAnyTimes(text, file);
    assert.equal(report.format, "sdif");
    assert.deepEqual(brief(report.swims), ["Avery Thompson|100 Freestyle SCY|58.42|2025-12-13|Winter Finals"]);
  }
  const hy3 = (fields: Record<number, string>) => columns(fields).slice(0, 128) + "00";
  const report = parseAnyTimes(
    [
      hy3({ 1: "B1Winter Finals" }),
      hy3({ 1: "D1F", 9: "Thompson", 29: "Avery", 89: "01132012", 97: " 13" }),
      hy3({ 1: "E1F", 16: "FG   100A" }),
      hy3({ 1: "E2F   58.42Y", 88: "12132025" }),
    ].join("\n"),
    "results.hy3"
  );
  assert.equal(report.format, "hy3");
  assert.deepEqual(brief(report.swims), ["Avery Thompson|100 Freestyle SCY|58.42|2025-12-13|Winter Finals"]);
});

test("dates in the ways people write them", () => {
  for (const [text, date] of [
    ["2026-01-18", "2026-01-18"], ["1/8/26", "2026-01-08"], ["12/13/2025", "2025-12-13"], ["Dec 12-14, 2025", "2025-12-12"],
    ["Nov 30 - Dec 2, 2025", "2025-11-30"], ["September 5 2025", "2025-09-05"], ["18 Jan 2026", "2026-01-18"], ["2/30/2025", ""], ["58.42", ""], ["", ""],
  ]) assert.equal(readDate(text!), date, text);
});

test("the preview flags what doesn't add up", () => {
  const [swim] = parseAnyTimes("Avery Thompson\t100 Y Free\t58.42\t12/13/2025\tWinter Finals").swims;
  const now = new Date("2025-12-20");
  assert.deepEqual(checkSwim(swim!, now), { problems: [], notes: [] });
  assert.ok(checkSwim({ ...swim!, timeInSeconds: 15 }, now).problems.includes("Too fast to be real"));
  assert.ok(checkSwim({ ...swim!, timeInSeconds: 40 }, now).notes[0]!.startsWith("Very fast"));
  assert.ok(checkSwim({ ...swim!, date: "2026-03-01" }, now).problems.includes("The date is in the future"));
  assert.ok(checkSwim({ ...swim!, distance: 500, timeInSeconds: 330, course: "LCM" }, now).notes.some((n) => /usually swum in yards/.test(n)));
  // And the server accepts what the preview passes.
  assert.equal(typeof validateUploadSwim(toUploadSwim(swim!, { meetName: "", date: "" })), "object");
});

test("says what's needed when nothing can be read", () => {
  assert.match(parseAnyTimes("").errors[0]!, /Paste some times/);
  assert.match(parseAnyTimes("hello there").errors[0]!, /event and a time/);
  assert.match(parseAnyTimes("58.42").warnings[0]!, /no event/);
});
