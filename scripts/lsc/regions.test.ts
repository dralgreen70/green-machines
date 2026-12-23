import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { strToU8, zipSync } from "fflate";
import { holdsResults, readZip } from "../../src/lib/race/resultsZip";
import { dayFromFileName, parseDays, resultZips, tableRows } from "./listing";
import { REGIONS, findRegion } from "./registry";
import { metroName, ohioName, parseGoMotionTable, seasonOfTitle } from "./regions/gomotion";
import { listUrl, parseCarolinaList } from "./regions/north-carolina";
import { parsePotomacList } from "./regions/potomac-valley";
import { latestVersions, parseSocalList, zipOnPage } from "./regions/southern-california";
import { Session } from "./session";
import { zipRegion } from "./zipRegion";

// Rows below are cut down from each region's real page.

describe("meet dates", () => {
  it("reads the ways regions write them", () => {
    assert.deepEqual(parseDays("Sept 26, 2026", 2026), { start: "2026-09-26", end: "2026-09-26" });
    assert.deepEqual(parseDays("Oct 3-4, 2026", 2026), { start: "2026-10-03", end: "2026-10-04" });
    assert.deepEqual(parseDays("Oct. 16-18", 2026), { start: "2026-10-16", end: "2026-10-18" });
    assert.deepEqual(parseDays("January 31 - February 1", 2026), { start: "2027-01-31", end: "2027-02-01" });
    assert.deepEqual(parseDays("July 16, 17, 19, 20", 2025), { start: "2026-07-16", end: "2026-07-20" });
    assert.deepEqual(parseDays("Dec 30 - Jan 2", 2026), { start: "2026-12-30", end: "2027-01-02" });
    assert.deepEqual(parseDays("31-11/1", 2026, 10), { start: "2026-10-31", end: "2026-11-01" });
    assert.deepEqual(parseDays("3-4", 2026, 10), { start: "2026-10-03", end: "2026-10-04" });
    assert.equal(parseDays("TBD", 2026, 10), null);
  });

  it("takes the first day from a Hy-Tek file name", () => {
    assert.equal(dayFromFileName("https://x.org/meet-results-2026-mr-free-season-starter-invitational-03oct2026-003_079512.zip"), "2026-10-03");
    assert.equal(dayFromFileName("https://x.org/MeetResults27-43.zip"), "");
  });
});

describe("Southern California", () => {
  const item = (href: string, name: string, dates: string) =>
    `<div><a href="${href}">${name}</a></div><div>${dates} - <a href="/results/pacific">Pacific</a></div>`;
  const html =
    item("/results/pacific/2026/12/17/spar-winter-kringle-day-1", "SPAR Winter Kringle", "12/17/2026 - 12/17/2026") +
    item("/results/pacific/2026/12/17/spar-winter-kringle-updated-day-1", "SPAR Winter Kringle - updated", "12/17/2026 - 12/17/2026") +
    item("/results/orange/2026/11/20/2026-mvn-turkey-classic_updated", "2026 MVN Turkey Classic_updated", "11/20/2026 - 11/23/2026") +
    item("/results/orange/2026/11/20/2026-mvn-turkey-classic", "2026 MVN Turkey Classic", "11/20/2026 - 11/23/2026");

  it("lists meets and keeps only the corrected posting", () => {
    const meets = parseSocalList(html);
    assert.equal(meets.length, 4);
    assert.deepEqual([meets[2]!.start, meets[2]!.end], ["2026-11-20", "2026-11-23"]);
    assert.deepEqual(latestVersions(meets).map((m) => m.name), ["SPAR Winter Kringle - updated", "2026 MVN Turkey Classic_updated"]);
    assert.equal(
      zipOnPage('<a href="/results/SDIF/753f/meet-results-2026-ca-trident-04dec2026-001.zip">SDIF File Download</a>'),
      "https://www.socalswim.org/results/SDIF/753f/meet-results-2026-ca-trident-04dec2026-001.zip"
    );
    assert.equal(zipOnPage("<p>No file</p>"), null);
  });
});

describe("Potomac Valley", () => {
  it("gives a meet's other sites the same dates", () => {
    const row = (date: string, name: string, file: string) =>
      `<tr><td>${date}</td><td><a href="https://www.pvswim.org/27-29">${name}</a></td><td><a href="https://www.files.pvswim.org/2627meet/${file}.pdf">Results</a></td><td><a href="https://www.files.pvswim.org/2627tm/MeetResults${file}.zip">TM Results</a></td><td></td></tr>`;
    const { meets } = parsePotomacList(
      `<table>${row("November 13-15", "November Open (FISH)", "27-29-fish")}${row("", "November Open (NCAP)", "27-29-ncap")}${row("January 8-10", "Winter Open", "27-50")}</table>`,
      2026
    );
    assert.deepEqual(meets.map((m) => [m.name, m.start, m.end]), [
      ["November Open (FISH)", "2026-11-13", "2026-11-15"],
      ["November Open (NCAP)", "2026-11-13", "2026-11-15"],
      ["Winter Open", "2027-01-08", "2027-01-10"],
    ]);
  });
});

describe("North Carolina", () => {
  it("uses the meet's dates, not the sanction deadline", () => {
    const html = `<tr><td><a href="events_view.php?SelectedID=3952">SC 26-27</a></td><td>NC26101</td><td><a href="events_view.php?SelectedID=3952">11/11/2026</a></td>
      <td><a href="events_view.php?SelectedID=3952">QCD Holiday Invite</a></td><td><a href="link.php?t=events&amp;f=events_file&amp;i=3952"></a></td>
      <td><a href="events_view.php?SelectedID=3952">12/11/2026</a></td><td><a href="events_view.php?SelectedID=3952">12/13/2026</a></td>
      <td><a target="_blank" href="link.php?t=events&amp;f=results_file&amp;i=3952"><i></i></a></td></tr>`;
    const { meets } = parseCarolinaList(html);
    assert.deepEqual(
      meets.map((m) => [m.name, m.start, m.end, m.zip]),
      [["QCD Holiday Invite", "2026-12-11", "2026-12-13", "https://www.swimnc.com/swimnc_meets/link.php?t=events&f=results_file&i=3952"]]
    );
    assert.match(listUrl(1), /FirstRecord=101/);
  });
});

describe("Ohio and Metropolitan", () => {
  it("skips event files and reads the Ohio table", () => {
    const html = `<tr><td>Oct 3-4, 2026</td><td>OH-27SC-17</td><td>CCS Rip It Meet</td><td>Open</td><td>Canton</td>
      <td><a href="/czohlsc/a/announcement.pdf">Meet Notice</a> <a href="/czohlsc/a/meet-events-2026-oh-ccs-rip-it-meet-03oct2026-001_005328.zip">Event File</a></td>
      <td><a href="/czohlsc/r/results.pdf">PDF</a> <a href="/czohlsc/UserFiles/2026-2027 SC Season/meet-results-2026-oh-ccs-rip-it-meet-03oct2026-no-dobs_044337.zip">ZIP</a></td></tr>`;
    const { meets, listed } = parseGoMotionTable(html, "2026-2027 SC Schedule/Results", ohioName, 2026);
    assert.equal(listed, 1);
    assert.equal(meets.length, 1);
    assert.deepEqual([meets[0]!.name, meets[0]!.start, meets[0]!.end], ["CCS Rip It Meet", "2026-10-03", "2026-10-04"]);
    assert.match(String(meets[0]!.zip), /2026-2027%20SC%20Season\/meet-results/);
  });

  it("follows Metropolitan's month headings and trusts the file when a meet moved", () => {
    const row = (day: string, name: string, file: string) =>
      `<tr><td>${day}</td><td>2609</td><td>08/17/2026</td><td><a href="/mrlsc/i.pdf">${name}</a><br>2 Sessions- Brooklyn</td><td><a href="/mrlsc/meet-events-x-26sep2026-002_041088.zip">Events</a></td><td><a href="/mrlsc/r.pdf">Results</a></td><td><a href="/mrlsc/${file}">CL2</a></td></tr>`;
    const html = `<tr><td>SEPTEMBER</td><td></td></tr>${row("26", "FREE Season Starter", "meet-results-2026-mr-free-season-starter-03oct2026-003_079512.zip")}
      <tr><td>OCTOBER</td><td></td></tr>${row("31-11/1", "TRI Fall Invitational †", "tri-fall_1.zip")}`;
    const { meets } = parseGoMotionTable(html, "2026-2027 SC", metroName, 2026);
    assert.deepEqual(meets.map((m) => [m.name, m.start, m.end]), [
      ["FREE Season Starter", "2026-10-03", "2026-10-03"],
      ["TRI Fall Invitational", "2026-10-31", "2026-11-01"],
    ]);
    assert.equal(seasonOfTitle("2026 LC", 0), 2025);
  });

  it("goes by file name when entry and result files share a label", () => {
    const cells = tableRows('<tr><td><a href="/a/meet-events-1.zip">Hytek File</a><a href="/a/meet-results-1.zip">Hytek File</a><a href="/a/Meet Entries-1.zip">CL2</a></td></tr>', "https://x.org")[0]!;
    assert.deepEqual(resultZips(cells).map((l) => l.href), ["https://x.org/a/meet-results-1.zip"]);
  });
});

describe("what's inside a zip", () => {
  const results = "D1F\nE2F   59.03Y";
  it("reads results and turns away entries and events, whatever they're called", () => {
    assert.equal(readZip(zipSync({ "Meet Results.hy3": strToU8(results), "Meet Results.cl2": strToU8("D0") })).results[0]?.name, "Meet Results.hy3");
    assert.equal(readZip(zipSync({ "Meet Results.hy3": strToU8("D1F\nE1F  100A 58.73Y") })).problem, "entries");
    assert.equal(readZip(zipSync({ "Meet Events-x.hyv": strToU8("x") })).problem, "entries");
    assert.equal(readZip(zipSync({ "photo.jpg": strToU8("x") })).problem, "empty");
    assert.equal(readZip(strToU8("not a zip")).problem, "broken");
    assert.equal(readZip(zipSync({ "all.zip": zipSync({ "a.hy3": strToU8(results) }) })).results.length, 1);
  });

  it("doesn't take an SDIF seed time for a result", () => {
    const line = (at: number, time: string) => `D0${" ".repeat(at - 2)}${time.padStart(8)}`.padEnd(160);
    assert.equal(holdsResults(line(88, "59.03")), false);
    assert.equal(holdsResults(line(115, "59.03")), true);
  });
});

describe("cookies", () => {
  it("sends a site's cookie back through its redirects", async () => {
    const seen: string[] = [];
    const site = (async (url: string, init: RequestInit) => {
      const cookie = (init.headers as Record<string, string>).Cookie ?? "";
      seen.push(`${new URL(url).pathname}|${cookie}`);
      if (!cookie) return new Response(null, { status: 302, headers: { location: "/list?check=1", "set-cookie": "sid=abc; path=/; HttpOnly" } });
      return new Response("meets");
    }) as unknown as typeof fetch;
    const session = new Session(site);
    assert.equal(await session.text("https://x.org/list"), "meets");
    assert.equal(await session.text("https://x.org/next"), "meets");
    assert.deepEqual(seen, ["/list|", "/list|sid=abc", "/next|sid=abc"]);
  });
});

describe("regions", () => {
  it("can be asked for by name or code, with no repeats", () => {
    assert.equal(findRegion("oh")?.id, "ohio");
    assert.equal(findRegion("nowhere"), undefined);
    assert.equal(new Set(REGIONS.map((r) => r.id)).size, REGIONS.length);
  });

  it("treats a page with no meets as broken, not as nothing new", async () => {
    const empty = zipRegion({ id: "x", lscCode: "X", label: "X", list: async () => ({ meets: [], listed: 12 }) });
    await assert.rejects(empty.collect({ swimmers: [], since: "2026-01-01", until: "2026-12-31" }), /page has probably changed/);
  });
});
