import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeShare } from "../race/share";
import type { RecapTime } from "../recap/recap";
import { newBests } from "./detect";
import { pbLine } from "./line";
import { MAX_LINES, pbMessage, type PbLine } from "./message";
import { sampleLines } from "./sample";

const now = new Date("2026-12-22T12:00:00Z");
const swim = (id: number, date: string, timeInSeconds: number, eventName = "100 FR SCY", meetName = `Meet ${date}`): RecapTime => ({
  id, eventName, timeInSeconds, date: `${date}T12:00:00.000Z`, meetName, course: eventName.slice(-3), splits: [],
});
const ids = (times: RecapTime[], added: number[]) => newBests(times, added, now).map((s) => s.time.id);

test("only a swim that was just added and beats the old best counts", () => {
  const times = [swim(1, "2025-11-15", 64.9), swim(2, "2026-12-12", 61.31)];
  assert.deepEqual(ids(times, [2]), [2]);
  assert.deepEqual(ids(times, []), []);
  assert.deepEqual(ids([times[0]!, swim(3, "2026-12-12", 65)], [3]), []);
});

test("first swims, old history and other courses aren't new bests", () => {
  assert.deepEqual(ids([swim(1, "2026-12-12", 61)], [1]), []);
  assert.deepEqual(ids([swim(1, "2024-01-01", 70), swim(2, "2025-01-01", 65)], [1, 2]), []);
  assert.deepEqual(ids([swim(1, "2026-10-01", 61), swim(2, "2026-12-12", 68, "100 FR LCM")], [2]), []);
});

test("a prelim best beaten in the final is told once, as the final", () => {
  const times = [swim(1, "2025-11-15", 64.9), swim(2, "2026-12-12", 62, "100 FR SCY", "Champs"), swim(3, "2026-12-13", 61.5, "100 FR SCY", "Champs")];
  assert.deepEqual(ids(times, [2, 3]), [3]);
});

test("a best that has already been beaten isn't news", () => {
  assert.deepEqual(ids([swim(1, "2025-01-01", 70), swim(2, "2026-12-01", 66), swim(3, "2026-12-15", 64)], [2]), []);
});

test("the race link is New PB against Old PB, with no full name in it", () => {
  const recap = newBests([swim(1, "2025-11-15", 64.9), swim(2, "2026-12-12", 61.31)], [2], now)[0]!;
  const line = pbLine({ firstName: "Avery", lastName: "Thompson" }, recap, "https://x.test", { table: "girls", ageGroup: "13-14" })!;
  assert.equal(line.swimmer, "Avery T.");
  assert.equal(line.event, "100 Yard Freestyle");
  assert.equal(line.cut, "0.42s to A Cut");
  const setup = decodeShare(new URL(line.raceUrl).searchParams.get("r")!);
  assert.ok(!("error" in setup));
  assert.deepEqual(setup.lanes.map((l) => [l.label, l.time]), [["Old PB", 64.9], ["New PB", 61.31]]);
  assert.ok(!JSON.stringify([line, setup]).includes("Thompson"));
  assert.equal(pbLine({ firstName: "Avery", lastName: "Thompson" }, recap, "https://x.test", null)!.cut, null);
});

test("the email has everything in both versions", () => {
  const links = { settings: "https://x.test/account#email", unsubscribe: "https://x.test/unsubscribe?t=5.abc" };
  const message = pbMessage(sampleLines("https://x.test"), links);
  assert.equal(message.subject, "New PB: Quinn H. dropped 3.59 in the 100 Yard Freestyle");
  for (const part of ["Quinn H.", "1:04.90", "1:01.31", "0.42s to A Cut", links.unsubscribe, "https://x.test/race?r="]) {
    assert.ok(message.text.includes(part), `text: ${part}`);
    assert.ok(message.html.includes(part), `html: ${part}`);
  }
  assert.equal(pbMessage(sampleLines("https://x.test", true), links).subject, "3 new PBs: Quinn H., Riley R.");
});

test("names and meets can't add markup or subject lines, and long lists are cut", () => {
  const nasty: PbLine = { swimmer: '<b>Q"</b>\r\nBcc: x', event: "100", oldTime: 60, newTime: 59, meet: "<script>", cut: null, raceUrl: "https://x.test" };
  const message = pbMessage(Array(MAX_LINES + 3).fill(nasty), { settings: "https://x.test", unsubscribe: "https://x.test" });
  assert.ok(!/[\r\n]/.test(message.subject));
  assert.ok(!message.html.includes("<script>") && !message.html.includes("<b>"));
  assert.ok(message.text.includes("And 3 more"));
});
