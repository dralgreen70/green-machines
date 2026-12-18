import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { strToU8, zipSync } from "fflate";
import { chooseMeetName, hyTekTextFromZip, parsePacDateRange, parsePacResultsHtml, swimsFromHyTek } from "./pacswim";
import type { TrackedSwimmer } from "./types";

const roster: TrackedSwimmer[] = [
  { id: 1, firstName: "Madyson", lastName: "Green", aliases: ["mady", "maddy"], clubs: ["tca"] },
  { id: 2, firstName: "Lilly", lastName: "Green" },
];

function resultLine(time: string, code: string, date: string): string {
  const chars = Array.from({ length: 130 }, () => " ");
  const shown = `${time.padStart(8, " ")}${code}`;
  "E2F".split("").forEach((char, index) => {
    chars[index] = char;
  });
  shown.split("").forEach((char, index) => {
    chars[3 + index] = char;
  });
  date.split("").forEach((char, index) => {
    chars[87 + index] = char;
  });
  return chars.join("");
}

describe("Pacific Swimming results", () => {
  it("reads zip links, dates, and the revised file from a results page", () => {
    const html = `
      <h2>2026 &bull; May</h2>
      <table class="resultsTbl">
        <tr><th>Date</th><th>Classes/Courses</th><th>Meet/Host</th><th>Location</th><th>Results</th></tr>
        <tr>
          <td class="date">May 10</td>
          <td class="courses">Senior (PC) &bull; SCY</td>
          <td class="meet">Senior 2 Post NCS Walk-On Meet (host: TCA)</td>
          <td class="loc">San Jose, CA</td>
          <td class="res">
            <a href="/userfiles/meets/documents/1/post-ncs.zip">SD3</a> (zipped)
          </td>
        </tr>
        <tr>
          <td class="date">Jul. 10 - Jul. 12</td>
          <td class="courses">Senior &bull; LCM</td>
          <td class="meet">2026 Superleague LCM Championships (host: TCA)</td>
          <td class="loc">San Jose, CA</td>
          <td class="res"></td>
        </tr>
      </table>
      <h2>2026 &bull; November</h2>
      <table class="resultsTbl">
        <tr>
          <td class="date">Nov. 14 - Nov. 15</td>
          <td class="courses">Age Group &bull; SCY</td>
          <td class="meet">TCA PC November SC C/B/A+ Splash Down</td>
          <td class="loc">San Ramon, CA</td>
          <td class="res">
            <a href="/userfiles/meets/a.zip">SD3</a>
            <a href="/userfiles/meets/splash-revised.zip">SD3</a>
          </td>
        </tr>
      </table>
    `;
    const parsed = parsePacResultsHtml(html);
    assert.equal(parsed.rows, 3);
    assert.equal(parsed.meets.length, 2);
    assert.equal(parsed.meets[0]?.name, "Senior 2 Post NCS Walk-On Meet (host: TCA)");
    assert.equal(parsed.meets[0]?.start, "2026-05-10");
    assert.equal(parsed.meets[0]?.course, "SCY");
    assert.equal(parsed.meets[0]?.zipUrl, "https://www.pacswim.org/userfiles/meets/documents/1/post-ncs.zip");
    assert.equal(parsed.meets[1]?.zipUrl, "https://www.pacswim.org/userfiles/meets/splash-revised.zip");
    assert.equal(parsed.meets[1]?.start, "2026-11-14");
    assert.equal(parsed.meets[1]?.end, "2026-11-15");
    assert.deepEqual(parsePacDateRange("Dec. 30 - Jan. 2", 2026), { start: "2026-12-30", end: "2027-01-02" });
  });

  it("extracts a matched swimmer, splits, and the full meet name from a Hy-Tek zip", () => {
    const swimmerLine = (last: string, first: string) => {
      const chars = Array.from({ length: 80 }, () => " ");
      "D1F".split("").forEach((char, index) => {
        chars[index] = char;
      });
      last.split("").forEach((char, index) => {
        chars[8 + index] = char;
      });
      first.split("").forEach((char, index) => {
        chars[28 + index] = char;
      });
      return chars.join("");
    };
    const hy3 = [
      swimmerLine("Green", "Madyson"),
      "E1F  798GreenFG   100A   58.73Y",
      resultLine("59.03", "Y", "11142026"),
      "G1F 2   27.88F 4   59.03",
      "E1F  798GreenFG    50A   27.65Y",
      resultLine("27.27", "Y", "11152026"),
      swimmerLine("Other", "Swimmer"),
      "E1F  100OtherFG    50A   30.00Y",
      resultLine("29.50", "Y", "11142026"),
    ].join("\n");
    const zipped = zipSync({ "Meet Results-splash.hy3": strToU8(hy3), "Meet Results-splash.cl2": strToU8("D0 not used") });
    const file = hyTekTextFromZip(zipped);
    assert.equal(file?.name, "Meet Results-splash.hy3");
    const meet = {
      name: "TCA PC November SC C/B/A+ Splash Down",
      start: "2026-11-14",
      end: "2026-11-15",
      course: "SCY" as const,
      zipUrl: "https://www.pacswim.org/splash.zip",
    };
    assert.equal(chooseMeetName(meet.name, "TCA PC November SC C/B/A+ Spla"), meet.name);
    const swims = swimsFromHyTek(file!.text, file!.name, meet, roster);
    assert.equal(swims.length, 2);
    assert.equal(swims[0]?.swimmer.id, 1);
    assert.equal(swims[0]?.eventName, "100 FR SCY");
    assert.equal(swims[0]?.timeInSeconds, 59.03);
    assert.equal(swims[0]?.date, "2026-11-14");
    assert.equal(swims[0]?.splits.length, 2);
    assert.equal(swims[0]?.splits[1]?.cumulativeSplitTime, 59.03);
    assert.equal(swims[1]?.eventName, "50 FR SCY");
    assert.equal(swims[1]?.date, "2026-11-15");
    assert.equal(swims.every((swim) => swim.meetName === meet.name), true);
  });
});
