import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { projectRace } from "@/lib/race/project";
import { prepareReel, SUMMARY_SECONDS, swimBadge, TITLE_SECONDS } from "@/lib/race/render/reel";
import { eventInfo, meetDates, meetsFor, meetSlug, raceModelFor, reelSwims, type RecapTime } from "./recap";

let nextId = 1;
function swim(eventName: string, time: number, date: string, meetName: string): RecapTime {
  return { id: nextId++, eventName, timeInSeconds: time, date: `${date}T00:00:00.000Z`, meetName, course: "SCY", splits: [] };
}

const times: RecapTime[] = [
  swim("50 Free SCY", 31.2, "2025-09-14", "Fall Kickoff"),
  swim("100 Free SCY", 68.4, "2025-09-14", "Fall Kickoff"),
  swim("50 Free SCY", 30.1, "2025-11-09", "November Invitational"),
  swim("100 Free SCY", 69.0, "2025-11-09", "November Invitational"),
  // A two-day meet with prelims and finals.
  swim("50 Free SCY", 29.9, "2026-01-17", "New Year Meet"),
  swim("50 Free SCY", 29.5, "2026-01-18", "New Year Meet"),
  swim("100 Free SCY", 67.1, "2026-01-18", "New Year Meet"),
  swim("100 Back SCY", 80.2, "2026-01-18", "New Year Meet"),
  // Same meet name a year later is a different meet.
  swim("50 Free SCY", 29.0, "2027-01-17", "New Year Meet"),
];

describe("meet recaps", () => {
  const meets = meetsFor(times);

  it("groups swims into meets, newest first, splitting repeat meet names by date", () => {
    assert.deepEqual(
      meets.map((m) => m.slug),
      ["2027-01-17-new-year-meet", "2026-01-17-new-year-meet", "2025-11-09-november-invitational", "2025-09-14-fall-kickoff"]
    );
    assert.equal(meets[1]!.swims.length, 4);
    assert.equal(meets[1]!.endDate, "2026-01-18");
  });

  it("compares each swim with the best from before the meet", () => {
    const newYear = meets[1]!;
    const fifties = newYear.swims.filter((s) => s.time.eventName === "50 Free SCY");
    // Both prelims and finals compare with the pre-meet best (30.1), not each other.
    assert.deepEqual(fifties.map((s) => s.drop), [0.2, 0.6]);
    const hundred = newYear.swims.find((s) => s.time.eventName === "100 Free SCY")!;
    assert.equal(hundred.previousBest?.timeInSeconds, 68.4);
    assert.equal(hundred.drop, 1.3);
    const back = newYear.swims.find((s) => s.time.eventName === "100 Back SCY")!;
    assert.equal(back.firstSwim, true);
    assert.equal(back.isBest, false);
    assert.equal(newYear.bests, 3);
    assert.equal(newYear.totalDrop, 2.1);
    // A slower swim is not a best.
    const nov = meets[2]!.swims.find((s) => s.time.eventName === "100 Free SCY")!;
    assert.equal(nov.isBest, false);
    assert.ok((nov.drop ?? 0) < 0);
  });

  it("lists events in program order and puts the biggest drops first in the reel", () => {
    const newYear = meets[1]!;
    assert.deepEqual(
      newYear.swims.map((s) => s.time.eventName),
      ["50 Free SCY", "50 Free SCY", "100 Free SCY", "100 Back SCY"]
    );
    assert.deepEqual(reelSwims(newYear, 3).map((s) => s.drop), [1.3, 0.6, 0.2]);
  });

  it("builds a one-lane race with a ghost of the previous best", () => {
    const hundred = meets[1]!.swims.find((s) => s.time.eventName === "100 Free SCY")!;
    const model = raceModelFor({ id: 1, firstName: "Madyson", lastName: "Green" }, hundred);
    assert.equal(model.heatName, "100 Yard Freestyle");
    assert.equal(model.ghosts.length, 1);
    assert.equal(model.ghosts[0]!.timeInSeconds, 68.4);
    const projection = projectRace(model, 10);
    assert.equal(projection.swimmers.length, 2);
    assert.equal(projection.standings[0]!.name, "Madyson G.");
    assert.equal(projection.duration, 68.4);
  });

  it("reads event names", () => {
    assert.equal(eventInfo(swim("200 IM SCY", 160, "2026-01-01", "x")).title, "200 Yard IM");
    assert.equal(eventInfo({ ...swim("50 Back LCM", 40, "2026-01-01", "x"), course: "LCM" }).lengths, 1);
    assert.equal(meetSlug("Spring Invitational!", "2026-03-15T00:00:00Z"), "2026-03-15-spring-invitational");
  });
});

describe("highlight reel", () => {
  const meets = meetsFor(times);
  const newYear = meets[1]!;
  const swimmer = { id: 7, firstName: "Mady", lastName: "S" };

  it("lays out a title card, each swim back to back, then the summary", () => {
    const reel = prepareReel(swimmer, newYear, reelSwims(newYear, 3));
    assert.equal(reel.name, "Mady S.");
    assert.equal(reel.segments.length, 3);
    assert.equal(reel.segments[0]!.start, TITLE_SECONDS);
    for (let i = 1; i < reel.segments.length; i += 1) {
      assert.equal(reel.segments[i]!.start, reel.segments[i - 1]!.end);
    }
    assert.equal(reel.summaryStart, reel.segments[2]!.end);
    assert.equal(reel.total, reel.summaryStart + SUMMARY_SECONDS);
    // Each swim is short enough that a 3-swim reel stays under about a minute and a half.
    for (const seg of reel.segments) assert.ok(seg.end - seg.start < 33, `segment ${seg.end - seg.start}s`);
  });

  it("labels drops, first swims, and slower swims", () => {
    const fifty = newYear.swims.find((s) => s.time.timeInSeconds === 29.5)!;
    assert.deepEqual(swimBadge(fifty), { text: "-0.60", tone: "best" });
    const back = newYear.swims.find((s) => s.time.eventName === "100 Back SCY")!;
    assert.equal(swimBadge(back).tone, "first");
    const slower = meets[2]!.swims.find((s) => s.time.eventName === "100 Free SCY")!;
    assert.deepEqual(swimBadge(slower), { text: "+0.60", tone: "plain" });
  });

  it("formats meet dates", () => {
    assert.equal(meetDates("2026-01-17", "2026-01-18"), "January 17–18, 2026");
    assert.equal(meetDates("2026-03-07", "2026-03-07"), "March 7, 2026");
    assert.equal(meetDates("2026-01-30", "2026-02-01"), "Jan 30 – Feb 1, 2026");
  });
});
