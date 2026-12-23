/**
 * Read a region's latest meets in full and print counts, to see that a site
 * and its files still parse. Prints no swimmer's name and writes nothing.
 */

import { parseHyTek } from "../../src/lib/race/hytek";
import { Session } from "./session";
import type { Region } from "./types";
import { resultsFiles, type ZipRegion } from "./zipRegion";

const isZipRegion = (region: Region): region is ZipRegion => "list" in region;

export async function probe(count: number, regions: Region[], since: string, until: string): Promise<number> {
  let bad = 0;
  for (const region of regions.filter(isZipRegion)) {
    console.log(`\n=== ${region.lscCode} ${region.label} ===`);
    try {
      const session = new Session();
      const { meets, listed, problems = [] } = await region.list(session, { since, until });
      const sorted = [...meets].sort((a, b) => b.end.localeCompare(a.end));
      console.log(`listed ${listed}, with a results link ${meets.length}, dates ${sorted[sorted.length - 1]?.start} to ${sorted[0]?.end}`);
      for (const problem of problems) console.log(`  note: ${problem}`);
      let done = 0;
      for (const meet of sorted) {
        if (done >= count) break;
        const { files, problem } = await resultsFiles(session, meet);
        if (problem) {
          console.log(`  ${meet.start} ${meet.name}: skipped, ${problem}`);
          continue;
        }
        done += 1;
        for (const file of files) {
          const { swims, errors } = parseHyTek(file.text, file.name);
          const people = new Set(swims.map((s) => `${s.lastName}|${s.firstName}|${s.age}`)).size;
          const split = swims.filter((s) => s.splits.length);
          const exact = split.filter((s) => Math.abs(s.splits[s.splits.length - 1]!.cumulativeSplitTime - s.timeInSeconds) < 0.06).length;
          const dates = [...new Set(swims.map((s) => s.date))].sort();
          console.log(`  ${meet.start} to ${meet.end}  ${meet.name}  (.${file.name.split(".").pop()})`);
          console.log(
            `    swimmers ${people}, swims ${swims.length}, swims with splits ${split.length} (${exact} add up to the finish), split rows ${split.reduce((n, s) => n + s.splits.length, 0)}`
          );
          console.log(
            `    teams ${new Set(swims.map((s) => s.team)).size}, no team ${swims.filter((s) => !s.team).length}, no age ${swims.filter((s) => !s.age).length}, courses ${[...new Set(swims.map((s) => s.course))].join("/")}, swum ${dates[0] || "?"} to ${dates[dates.length - 1] || "?"}, no date ${swims.filter((s) => !s.date).length}`
          );
          if (errors.length) console.log(`    errors: ${errors.join("; ")}`);
        }
      }
      if (!done) bad += 1;
    } catch (error) {
      bad += 1;
      console.log(`  FAILED: ${error instanceof Error ? error.message : error}`);
    }
  }
  return bad ? 1 : 0;
}
