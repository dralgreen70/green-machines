/**
 * A region that posts a Hy-Tek zip per meet. The region only has to list its
 * meets; downloading, checking what's in the zip and parsing happen here.
 */

import { readZip } from "../../src/lib/race/resultsZip";
import { mapPool } from "./http";
import { swimsFromHyTek } from "./pacswim";
import { Session } from "./session";
import type { CollectOptions, Collected, CourseCode, Region } from "./types";

export interface ListedMeet {
  /** Identifies the file, so a revised one with a new address is read again. Usually its address. */
  key: string;
  name: string;
  /** YYYY-MM-DD */
  start: string;
  end: string;
  course: CourseCode;
  /** Where the zip is. A function when finding out takes another request. */
  zip: string | ((session: Session) => Promise<string | null>);
}

export interface Listing {
  meets: ListedMeet[];
  /** Rows on the page, with or without results. */
  listed: number;
  /** Something on the page we couldn't read, to look into. */
  problems?: string[];
}

export interface ZipRegion extends Region {
  list: (session: Session, options: Pick<CollectOptions, "since" | "until">) => Promise<Listing>;
}

export async function resultsFiles(session: Session, meet: ListedMeet): Promise<{ files: Array<{ name: string; text: string }>; problem: string | null }> {
  const url = typeof meet.zip === "string" ? meet.zip : await meet.zip(session);
  if (!url) return { files: [], problem: "no results file on the meet's page yet" };
  const zip = readZip(await session.bytes(url));
  if (zip.results.length) return { files: zip.results, problem: null };
  return { files: [], problem: zip.problem === "entries" ? "only entries or events in the zip" : "no Hy-Tek results in the zip" };
}

export function zipRegion(config: { id: string; lscCode: string; label: string; list: ZipRegion["list"] }): ZipRegion {
  return {
    ...config,
    async collect(options: CollectOptions): Promise<Collected> {
      const session = new Session();
      options.log?.(`${config.label}: fetching meet list`);
      const { meets, listed, problems = [] } = await config.list(session, options);
      if (!meets.length) throw new Error(`${config.label}: found no meets with results. The page has probably changed.`);
      const unique = [...new Map(meets.map((meet) => [meet.key, meet])).values()];
      const inRange = unique.filter((meet) => meet.end >= options.since && meet.start <= options.until);
      const all = inRange.map((meet) => ({ meet, readers: options.readersOf?.(meet.key, meet.end) ?? options.swimmers }));
      const list = all.filter((item) => item.readers.length);
      options.log?.(`${config.label}: ${listed} meets listed, ${all.length} with results in range, ${list.length} to read`);
      const out: Collected = {
        meetsDiscovered: listed,
        meetsWithFiles: 0,
        filesSkipped: all.length - list.length,
        swims: [],
        errors: [...problems],
        read: [],
        failed: [],
      };
      await mapPool(list, 3, async ({ meet, readers }) => {
        const label = `${meet.start} ${meet.name}`;
        try {
          const { files, problem } = await resultsFiles(session, meet);
          if (problem) {
            // Not marked as read, so a zip that's fixed or added later is picked up.
            out.errors.push(`${label}: ${problem}`);
            out.failed.push(meet.key);
            return;
          }
          for (const file of files) out.swims.push(...swimsFromHyTek(file.text, file.name, meet, readers, config.id));
          out.meetsWithFiles += 1;
          out.read.push(meet.key);
        } catch (error) {
          out.errors.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
          out.failed.push(meet.key);
        }
      });
      return out;
    },
  };
}
