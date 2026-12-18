import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchSwimmer, teamMatches, withHints, type AthleteName } from "./matcher";
import type { TrackedSwimmer } from "./types";

const roster: TrackedSwimmer[] = [
  withHints({ id: 1, firstName: "Madyson", lastName: "Green" }),
  withHints({ id: 2, firstName: "Lilly", lastName: "Green" }),
  withHints({ id: 3, firstName: "Sydney", lastName: "Steiger" }),
];

function athlete(firstName: string, lastName: string, team?: string): AthleteName {
  return { firstName, lastName, team };
}

describe("LSC swimmer matching", () => {
  it("matches exact names and known nicknames", () => {
    assert.equal(matchSwimmer(roster, athlete("Madyson", "Green"))?.id, 1);
    assert.equal(matchSwimmer(roster, athlete("Mady", "Green", "TCA"))?.id, 1);
    assert.equal(matchSwimmer(roster, athlete("Maddy", "Green"))?.id, 1);
    assert.equal(matchSwimmer(roster, athlete("Lily", "Green"))?.id, 2);
    assert.equal(matchSwimmer(roster, athlete("Sydney", "Steiger", "RACE-NT"))?.id, 3);
  });

  it("rejects a different last name, a different club nickname, and a tie", () => {
    assert.equal(matchSwimmer(roster, athlete("Madyson", "Greene")), null);
    assert.equal(matchSwimmer(roster, athlete("Mady", "Green", "OTHER")), null);
    assert.equal(teamMatches("RACE-NT", ["race"]), true);
    assert.equal(teamMatches("Thunder Coast Aquatics", ["tca", "thunder coast"]), true);
    const twins: TrackedSwimmer[] = [
      withHints({ id: 1, firstName: "Madyson", lastName: "Green", clubs: [] }),
      { id: 4, firstName: "Maddox", lastName: "Green", aliases: ["mady"] },
    ];
    assert.equal(matchSwimmer(twins, athlete("Mady", "Green")), null);
  });
});
