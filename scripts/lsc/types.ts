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
   * match from another team, to break a tie, and to hold results that may be
   * another swimmer's.
   */
  clubs?: string[];
  /** Birth month, when the family gave it. Checked against the age in a results file. */
  birth?: { month: number; year: number };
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
  teamName?: string;
  /** Age on the result line. */
  age?: number;
  source: string;
}

export interface SourceRun {
  id: string;
  label: string;
  meetsDiscovered: number;
  meetsWithFiles: number;
  filesSkipped: number;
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
  /**
   * Whose swims to look for in one results file. Empty skips the download.
   * Left out, every file is read for everyone.
   */
  readersOf?: (key: string, meetEnd: string) => TrackedSwimmer[];
  /** YYYY-MM-DD. Meets that end before this day are not downloaded. */
  since: string;
  /** YYYY-MM-DD inclusive. Defaults to a week past today. */
  until: string;
  log?: (line: string) => void;
}

/** One place results are posted. A new region is a file in regions/ and a line in registry.ts. */
export interface Region {
  /** Stored with files and checks, so never change it. */
  id: string;
  /** USA Swimming's code for the LSC. */
  lscCode: string;
  label: string;
  collect: (options: CollectOptions) => Promise<Collected>;
}

export interface Collected {
  meetsDiscovered: number;
  /** Files that could be read this time. */
  meetsWithFiles: number;
  /** Files already read on an earlier check. */
  filesSkipped: number;
  swims: LscSwim[];
  errors: string[];
  /** Keys of the files read, and of the ones that failed and need another try. */
  read: string[];
  failed: string[];
}
