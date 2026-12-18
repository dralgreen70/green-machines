/**
 * Shared shapes for the LSC results sync.
 *
 * An LSC source discovers meets, reads the public results file, and returns
 * swims already matched to tracked swimmers. The sync runner dedupes those
 * swims and writes SwimTime / SwimSplit rows. Sources do not talk to the database.
 */

export type CourseCode = "SCY" | "SCM" | "LCM";

/** A roster swimmer the sync is allowed to import. */
export interface TrackedSwimmer {
  /** Database id. Dry-run swimmers use a positive placeholder that is never written. */
  id: number;
  firstName: string;
  lastName: string;
  /** Extra first-name spellings ("Mady" for Madyson). Exact last name is still required. */
  aliases?: string[];
  /**
   * Club codes or names ("RACE", "Thunder Coast"). Used to reject an alias
   * match from another team, and to break a tie. Not a schema field.
   */
  clubs?: string[];
}

export interface LscSplit {
  distance: number;
  splitTime: number;
  cumulativeSplitTime: number;
}

export type SwimRound = "final" | "prelim" | "timed" | "";

/** One individual result for a tracked swimmer. */
export interface LscSwim {
  swimmer: TrackedSwimmer;
  eventName: string;
  timeInSeconds: number;
  /** YYYY-MM-DD. Hy-Tek files have the swim date. PDFs use the meet start. */
  date: string;
  /** YYYY-MM-DD inclusive end, when the file has no per-swim date. */
  meetEnd?: string;
  meetName: string;
  course: CourseCode;
  splits: LscSplit[];
  round: SwimRound;
  /** Team text from the result line, when the file has one. */
  team?: string;
  source: string;
}

export interface SourceRun {
  id: string;
  label: string;
  meetsDiscovered: number;
  meetsWithFiles: number;
  meetsMatched: number;
  timesFound: number;
  splitRows: number;
  inserted: number;
  splitsBackfilled: number;
  updated: number;
  skippedDuplicates: number;
  errors: string[];
  fatal: boolean;
  swimmers: SwimmerRun[];
}

export interface SwimmerRun {
  name: string;
  meets: { date: string; meetName: string; times: number; splits: number }[];
}

export interface CollectOptions {
  swimmers: TrackedSwimmer[];
  /** YYYY-MM-DD. Meets that end before this day are not downloaded. */
  since: string;
  /** YYYY-MM-DD inclusive. Defaults to a week past today. */
  until: string;
  log?: (line: string) => void;
}
