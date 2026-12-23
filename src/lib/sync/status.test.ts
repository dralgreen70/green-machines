import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cleanNames } from "./results";
import { REGIONS } from "../../../scripts/lsc/registry";
import { SOURCES, statusFrom } from "./status";

const at = (day: string) => new Date(`2026-12-${day}T14:00:00Z`);

describe("when results were last checked", () => {
  const all = (day: string, skip: string[] = []) =>
    Object.keys(SOURCES).filter((id) => !skip.includes(id)).map((source) => ({ source, ok: true, finishedAt: at(day) }));

  it("names the regions that couldn't be checked instead of claiming they were", () => {
    const status = statusFrom([...all("21", ["ohio"]), { source: "ohio", ok: true, finishedAt: at("10") }, { source: "ohio", ok: false, finishedAt: at("21") }], at("22"));
    assert.equal(status.checkedAt, at("21").toISOString());
    assert.deepEqual(status.behind, ["Ohio"]);
    assert.equal(status.sources.find((s) => s.id === "ohio")?.failing, true);
    assert.deepEqual(statusFrom(all("21"), at("22")).behind, []);
  });

  it("says when checks have stopped, and says nothing before the first one", () => {
    assert.equal(statusFrom(all("10"), at("22")).late, true);
    assert.deepEqual(statusFrom([]), { ...statusFrom([]), checkedAt: null, late: false, behind: [] });
  });

  it("knows every region the sync checks", () => {
    assert.deepEqual(Object.keys(SOURCES).sort(), REGIONS.map((r) => r.id).sort());
  });
});

describe("teams and other names", () => {
  it("tidies what a family types", () => {
    assert.deepEqual(cleanNames(" TCA, Thunder Coast ,tca,, "), ["TCA", "Thunder Coast"]);
    assert.deepEqual(cleanNames(["Mady", 4, "x".repeat(200)]), ["Mady"]);
    assert.deepEqual(cleanNames(undefined), []);
  });
});
