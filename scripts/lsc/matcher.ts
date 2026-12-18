/**
 * Match a result-file athlete to a tracked swimmer.
 *
 * Last name must match. First name must match exactly, or be a known alias
 * ("Mady" / "Maddy" for Madyson). An alias is rejected when the result names
 * a team and that team is not one of the swimmer's clubs, so another Mady
 * Green on a different team is not imported. Two roster swimmers who still
 * tie are left unmatched.
 */

import { normalizeName } from "../../src/lib/uploads/plan";
import type { TrackedSwimmer } from "./types";

/**
 * Clubs and spellings that are not columns on Swimmer. Add a row when a new
 * tracked swimmer is posted under a nickname or a short team code.
 */
const HINTS: Record<string, { aliases: string[]; clubs: string[] }> = {
  "green|madyson": {
    aliases: ["mady", "maddy", "maddie"],
    clubs: ["tca", "thunder coast", "thunder coast aquatics"],
  },
  "green|lilly": {
    aliases: ["lily"],
    clubs: [],
  },
  "steiger|sydney": {
    aliases: [],
    clubs: ["race"],
  },
};

export function hintKey(firstName: string, lastName: string): string {
  return `${normalizeName(lastName)}|${normalizeName(firstName)}`;
}

export function withHints(swimmer: TrackedSwimmer): TrackedSwimmer {
  const hint = HINTS[hintKey(swimmer.firstName, swimmer.lastName)];
  if (!hint) return swimmer;
  return {
    ...swimmer,
    aliases: unique([...(swimmer.aliases ?? []), ...hint.aliases]),
    clubs: unique([...(swimmer.clubs ?? []), ...hint.clubs]),
  };
}

function unique(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

/** "RACE-NT" and "Thunder Coast Aquatics" both match the hint list. */
export function teamMatches(team: string, clubs: string[]): boolean {
  const compact = team.toLowerCase().replace(/[^a-z0-9]/g, "");
  const code = team.split("-")[0]?.toLowerCase().replace(/[^a-z0-9]/g, "") ?? "";
  if (!compact) return false;
  return clubs.some((club) => {
    const wanted = club.toLowerCase().replace(/[^a-z0-9]/g, "");
    return Boolean(wanted) && (code === wanted || compact.includes(wanted));
  });
}

export interface AthleteName {
  firstName: string;
  lastName: string;
  team?: string;
}

/**
 * The one tracked swimmer this athlete is, or null when nobody matches or
 * more than one swimmer still fits.
 */
export function matchSwimmer(roster: TrackedSwimmer[], athlete: AthleteName): TrackedSwimmer | null {
  const last = normalizeName(athlete.lastName);
  const first = normalizeName(athlete.firstName);
  if (!last || !first) return null;
  const team = athlete.team?.trim() || "";

  const candidates = roster
    .map((swimmer) => ({ swimmer, score: firstNameScore(swimmer, first, last) }))
    .filter((candidate) => candidate.score > 0);
  if (!candidates.length) return null;

  if (candidates.length === 1) {
    const only = candidates[0]!;
    if (only.score === 1 && team && only.swimmer.clubs?.length && !teamMatches(team, only.swimmer.clubs)) {
      return null;
    }
    return only.swimmer;
  }

  const best = Math.max(...candidates.map((candidate) => candidate.score));
  const tied = candidates.filter((candidate) => candidate.score === best);
  if (team) {
    const byClub = tied.filter((candidate) => candidate.swimmer.clubs?.length && teamMatches(team, candidate.swimmer.clubs));
    if (byClub.length === 1) return byClub[0]!.swimmer;
    if (byClub.length > 1) return null;
  }
  return tied.length === 1 ? tied[0]!.swimmer : null;
}

/** 2 = exact first name, 1 = alias, 0 = no. Last name is required either way. */
function firstNameScore(swimmer: TrackedSwimmer, first: string, last: string): number {
  if (normalizeName(swimmer.lastName) !== last) return 0;
  if (normalizeName(swimmer.firstName) === first) return 2;
  const aliases = (swimmer.aliases ?? []).map((alias) => normalizeName(alias));
  return aliases.includes(first) ? 1 : 0;
}
