/**
 * Run the public LSC results sync.
 *
 *   npx tsx scripts/sync-lsc.ts
 *   npx tsx scripts/sync-lsc.ts --dry-run --swimmers "Madyson Green,Lilly Green,Sydney Steiger"
 *   npx tsx scripts/sync-lsc.ts --since 2026-03-01 --source pacific
 *
 * Dry-run discovers and parses the live sites and prints what it would write.
 * With --swimmers it does not open a database connection; without, it reads the
 * roster and writes nothing. Without --dry-run, new swims are inserted. A swim we already have
 * (sameSwim) is not inserted again; missing splits are backfilled.
 *
 * Regions are in registry.ts and fail on their own: a broken site is a warning
 * and shows on the admin page. The process only exits non-zero when none worked.
 */

import { collapseRounds, noonUtc, planSwims, sameTimeSwim, type StoredTime } from "./dedupe";
import { safeDisplayName } from "../../src/lib/race/privacy";
import { identify, learnClub, withHints } from "./matcher";
import { probe } from "./probe";
import { findRegion, REGIONS } from "./registry";
import { filesRead, finishSource, holdMatches, loadRoster, readersFor, recordRun, rememberClubs, rememberFiles, type RosterRow } from "./state";
import type { CollectOptions, Collected, LscSwim, Region, SourceRun, SwimmerRun, TrackedSwimmer } from "./types";

interface Args {
  dryRun: boolean;
  since: string;
  until: string;
  /** Region ids; empty means all of them. */
  sources: string[];
  /** Only read this many recent meets per region and print counts. */
  probe: number;
  names: { firstName: string; lastName: string }[];
}

/** A year back. Files already read are skipped, so going back this far costs one page. */
export function defaultSince(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), now.getUTCDate())).toISOString().slice(0, 10);
}

export function defaultUntil(now = new Date()): string {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 7));
  return next.toISOString().slice(0, 10);
}

export function parseArgs(argv: string[], now = new Date()): Args {
  const args: Args = {
    dryRun: false,
    since: defaultSince(now),
    until: defaultUntil(now),
    sources: [],
    probe: 0,
    names: [],
  };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]!;
    const next = argv[index + 1];
    if (flag === "--dry-run") args.dryRun = true;
    else if (flag === "--since" && next) {
      args.since = next.slice(0, 10);
      index += 1;
    } else if (flag === "--until" && next) {
      args.until = next.slice(0, 10);
      index += 1;
    } else if (flag === "--source" && next) {
      for (const text of next.split(",").filter((part) => part.trim().toLowerCase() !== "all")) {
        const region = findRegion(text);
        if (!region) throw new Error(`Unknown --source ${text}. Use all, or: ${REGIONS.map((r) => r.id).join(", ")}.`);
        args.sources.push(region.id);
      }
      index += 1;
    } else if (flag === "--swimmers" && next) {
      args.names = parseSwimmerList(next);
      index += 1;
    } else if (flag === "--probe" && next) {
      args.probe = Math.max(1, Math.min(10, Number(next) || 1));
      index += 1;
    } else if (flag === "--help" || flag === "-h") {
      throw new Error("help");
    } else {
      throw new Error(`Unknown argument ${flag}`);
    }
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(args.since) || !/^\d{4}-\d{2}-\d{2}$/.test(args.until)) {
    throw new Error("--since and --until must be YYYY-MM-DD");
  }
  return args;
}

export function parseSwimmerList(text: string): { firstName: string; lastName: string }[] {
  return text
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const words = part.split(/\s+/);
      if (words.length < 2) throw new Error(`Swimmer "${part}" needs a first and last name`);
      return { firstName: words.slice(0, -1).join(" "), lastName: words[words.length - 1]! };
    });
}

function swimmersFromNames(names: { firstName: string; lastName: string }[]): TrackedSwimmer[] {
  return names.map((name, index) => withHints({ id: index + 1, firstName: name.firstName, lastName: name.lastName }));
}

/** One client for the whole run. */
let client: import("@prisma/client").PrismaClient | null = null;
async function database() {
  if (client) return client;
  const { readDatabaseUrlFromEnv } = await import("../database-url");
  const databaseUrl = readDatabaseUrlFromEnv();
  if (!databaseUrl.ok) throw new Error(databaseUrl.message);
  const { PrismaClient } = await import("@prisma/client");
  client = new PrismaClient();
  return client;
}

async function loadSwimmers(names: { firstName: string; lastName: string }[]): Promise<RosterRow[]> {
  const tracked = (await loadRoster(await database())).map((row) => ({ ...row, swimmer: withHints(row.swimmer) }));
  if (!names.length) return tracked;
  const wanted = new Set(names.map((name) => `${name.firstName.toLowerCase()}|${name.lastName.toLowerCase()}`));
  return tracked.filter(({ swimmer }) => wanted.has(`${swimmer.firstName.toLowerCase()}|${swimmer.lastName.toLowerCase()}`));
}

async function storedTimes(swimmerId: number): Promise<StoredTime[]> {
  const prisma = await database();
  const rows = await prisma.swimTime.findMany({
    where: { swimmerId },
    select: {
      id: true,
      eventName: true,
      timeInSeconds: true,
      date: true,
      meetName: true,
      course: true,
      _count: { select: { splits: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    eventName: row.eventName,
    timeInSeconds: row.timeInSeconds,
    date: row.date.toISOString(),
    meetName: row.meetName,
    course: row.course,
    splitCount: row._count.splits,
  }));
}

/** Returns the ids of the swims it added. */
async function applyPlans(swimmerId: number, plans: ReturnType<typeof planSwims>): Promise<number[]> {
  const added: number[] = [];
  const prisma = await database();
  for (const plan of plans) {
    const swim = plan.swim;
    const splits = swim.splits.map((split) => ({
      distance: split.distance,
      splitTime: split.splitTime,
      cumulativeSplitTime: split.cumulativeSplitTime,
    }));
    try {
      if (plan.insert) {
        const created = await prisma.swimTime.create({
          data: {
            swimmerId,
            eventName: swim.eventName,
            timeInSeconds: swim.timeInSeconds,
            date: noonUtc(swim.date),
            meetName: swim.meetName,
            course: swim.course,
          },
        });
        added.push(created.id);
        if (splits.length) {
          await prisma.swimSplit.createMany({ data: splits.map((split) => ({ ...split, swimTimeId: created.id })) });
        }
        continue;
      }
      if (plan.existingId == null) continue;
      if (plan.updateMeet) {
        await prisma.swimTime.update({
          where: { id: plan.existingId },
          data: { meetName: swim.meetName },
        });
      }
      if (plan.backfillSplits) {
        await prisma.swimSplit.createMany({ data: splits.map((split) => ({ ...split, swimTimeId: plan.existingId! })) });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`  Could not write ${swim.eventName} on ${swim.date}: ${message}`);
    }
  }
  return added;
}

/**
 * Note new bests for the people who manage or follow each swimmer; the site
 * emails them. A problem here never fails the sync: the times are already in.
 */
async function queueNewBests(added: Map<number, number[]>): Promise<void> {
  if (![...added.values()].some((ids) => ids.length)) return;
  const { queuePbRecaps } = await import("../../src/lib/pb/queue");
  const prisma = await database();
  try {
    let queued = 0;
    for (const [swimmerId, ids] of added) queued += await queuePbRecaps(prisma, swimmerId, ids);
    console.log(`\nnew PB emails queued: ${queued}`);
  } catch (error) {
    const missing = (error as { code?: unknown } | null)?.code === "P2021";
    console.warn(missing ? "\nPB emails skipped: run Apply database updates first." : `\nPB emails skipped: ${error instanceof Error ? error.message : error}`);
  }
}

/** The run log can be public, so it never prints a full name. */
const logName = (swimmer: TrackedSwimmer) => safeDisplayName(swimmer.firstName, swimmer.lastName);

function swimmerRuns(swims: LscSwim[], roster: TrackedSwimmer[]): SwimmerRun[] {
  const byName = new Map<string, SwimmerRun>();
  for (const swimmer of roster) {
    byName.set(`${swimmer.firstName} ${swimmer.lastName}`, { name: logName(swimmer), meets: [] });
  }
  for (const swim of collapseRounds(swims)) {
    const name = `${swim.swimmer.firstName} ${swim.swimmer.lastName}`;
    const run = byName.get(name) ?? { name: logName(swim.swimmer), meets: [] };
    const meet = run.meets.find((item) => item.meetName === swim.meetName && item.date === swim.date);
    if (meet) {
      meet.times += 1;
      meet.splits += swim.splits.length;
    } else {
      run.meets.push({ date: swim.date, meetName: swim.meetName, times: 1, splits: swim.splits.length });
    }
    byName.set(name, run);
  }
  for (const run of byName.values()) {
    run.meets.sort((a, b) => a.date.localeCompare(b.date) || a.meetName.localeCompare(b.meetName));
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

async function finish(
  id: string,
  label: string,
  collected: Collected,
  roster: TrackedSwimmer[],
  dryRun: boolean,
  added: Map<number, number[]>
): Promise<SourceRun> {
  const collapsed = collapseRounds(collected.swims);
  const matchedMeets = new Set(collapsed.map((swim) => swim.meetName));
  let inserted = 0;
  let splitsBackfilled = 0;
  let updated = 0;
  let skippedDuplicates = 0;
  const bySwimmer = new Map<number, LscSwim[]>();
  for (const swim of collected.swims) {
    const list = bySwimmer.get(swim.swimmer.id) ?? [];
    list.push(swim);
    bySwimmer.set(swim.swimmer.id, list);
  }
  for (const [swimmerId, swims] of bySwimmer) {
    const existing = dryRun ? [] : await storedTimes(swimmerId);
    const plans = planSwims(swims, existing);
    inserted += plans.filter((plan) => plan.insert).length;
    splitsBackfilled += plans.filter((plan) => plan.backfillSplits).length;
    updated += plans.filter((plan) => plan.updateMeet).length;
    skippedDuplicates += plans.filter((plan) => !plan.insert && !plan.backfillSplits && !plan.updateMeet).length;
    if (!dryRun) added.set(swimmerId, [...(added.get(swimmerId) ?? []), ...(await applyPlans(swimmerId, plans))]);
  }
  return {
    id,
    label,
    meetsDiscovered: collected.meetsDiscovered,
    meetsWithFiles: collected.meetsWithFiles,
    filesSkipped: collected.filesSkipped,
    meetsMatched: matchedMeets.size,
    timesFound: collapsed.length,
    splitRows: collapsed.reduce((total, swim) => total + swim.splits.length, 0),
    inserted,
    splitsBackfilled,
    updated,
    skippedDuplicates,
    errors: collected.errors,
    fatal: false,
    swimmers: swimmerRuns(collected.swims, roster),
  };
}

/** Split swims into the swimmer's own, ones to ask the family about, and someone else's. */
export function sortSwims(swims: LscSwim[], learned = new Map<number, string>()): { ours: LscSwim[]; ask: LscSwim[]; other: number } {
  const bySwimmer = new Map<number, LscSwim[]>();
  for (const swim of swims) bySwimmer.set(swim.swimmer.id, [...(bySwimmer.get(swim.swimmer.id) ?? []), swim]);
  const ours: LscSwim[] = [];
  const ask: LscSwim[] = [];
  let other = 0;
  for (const [id, list] of bySwimmer) {
    const judged = list.map((swim) => ({ swim, verdict: identify(swim.swimmer, swim) }));
    const mine = judged.filter((j) => j.verdict === "ours").map((j) => j.swim);
    ask.push(...judged.filter((j) => j.verdict === "ask").map((j) => j.swim));
    other += judged.filter((j) => j.verdict === "no").length;
    if (list[0]!.swimmer.clubs?.length) {
      ours.push(...mine);
      continue;
    }
    const { club, mixed } = learnClub(mine);
    if (mixed) ask.push(...mine);
    else {
      ours.push(...mine);
      if (club) learned.set(id, club);
    }
  }
  return { ours, ask, other };
}

function heldSummary(swims: LscSwim[]): string {
  const counts = new Map<string, number>();
  for (const swim of swims) {
    const key = `${logName(swim.swimmer)} for ${swim.team || "no team"}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].map(([key, n]) => `${key} (${n})`).join(", ");
}

function fatalRun(id: string, label: string, error: unknown): SourceRun {
  const message = error instanceof Error ? error.message : String(error);
  return {
    id,
    label,
    meetsDiscovered: 0,
    meetsWithFiles: 0,
    filesSkipped: 0,
    meetsMatched: 0,
    timesFound: 0,
    splitRows: 0,
    inserted: 0,
    splitsBackfilled: 0,
    updated: 0,
    skippedDuplicates: 0,
    errors: [message],
    fatal: true,
    swimmers: [],
  };
}

function printRun(run: SourceRun, dryRun: boolean): void {
  console.log(`\n=== ${run.label} ===`);
  if (run.fatal) console.log("status: FAILED");
  console.log(`meets discovered: ${run.meetsDiscovered}`);
  console.log(`files read: ${run.meetsWithFiles}`);
  console.log(`files already read: ${run.filesSkipped}`);
  console.log(`meets matched: ${run.meetsMatched}`);
  console.log(`times found: ${run.timesFound}`);
  console.log(`split rows: ${run.splitRows}`);
  console.log(`${dryRun ? "would insert" : "inserted"}: ${run.inserted}`);
  console.log(`splits backfilled: ${run.splitsBackfilled}`);
  console.log(`updated: ${run.updated}`);
  console.log(`skipped duplicates: ${run.skippedDuplicates}`);
  console.log(`errors: ${run.errors.length}`);
  for (const error of run.errors.slice(0, 15)) console.log(`  error: ${error}`);
  if (run.errors.length > 15) console.log(`  error: ... ${run.errors.length - 15} more`);
  if (!run.swimmers.length) {
    console.log("swimmers: none matched");
    return;
  }
  for (const swimmer of run.swimmers) {
    if (!swimmer.meets.length) {
      console.log(`\n${swimmer.name}: 0 meets, 0 times, 0 splits`);
      continue;
    }
    const times = swimmer.meets.reduce((total, meet) => total + meet.times, 0);
    const splits = swimmer.meets.reduce((total, meet) => total + meet.splits, 0);
    const meetCount = new Set(swimmer.meets.map((meet) => meet.meetName)).size;
    console.log(`\n${swimmer.name}: ${meetCount} meets, ${times} times, ${splits} splits`);
    for (const meet of swimmer.meets) {
      console.log(`  ${meet.date}  ${meet.meetName}  ${meet.times} times, ${meet.splits} splits`);
    }
  }
}

const HELP = `LaneReel LSC results sync

  npx tsx scripts/sync-lsc.ts [--dry-run] [--swimmers "First Last, First Last"]
                              [--since YYYY-MM-DD] [--until YYYY-MM-DD]
                              [--source ohio,PV|all] [--probe 2]

--dry-run writes nothing. With --swimmers it needs no database; without, it uses the roster.
--probe reads the latest meets of each region in full and prints counts, with no names and no database.
`;

export async function runLscSync(argv: string[]): Promise<number> {
  try {
    return await run(argv);
  } finally {
    await client?.$disconnect();
    client = null;
  }
}

async function run(argv: string[]): Promise<number> {
  let args: Args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "help") {
      console.log(HELP);
      return 0;
    }
    console.error(message);
    return 1;
  }

  console.log(`\nLaneReel LSC sync${args.dryRun ? " (dry run)" : ""}`);
  console.log(`Range: ${args.since} through ${args.until}`);
  const regions = REGIONS.filter((region) => !args.sources.length || args.sources.includes(region.id));
  console.log(`Regions: ${regions.map((region) => region.lscCode).join(", ")}`);
  if (args.probe) return probe(args.probe, regions, args.since, args.until);

  const startedAt = new Date();
  // A dry run for typed names needs no database.
  const offline = args.dryRun && args.names.length > 0;
  let roster: RosterRow[];
  try {
    roster = offline ? swimmersFromNames(args.names).map((swimmer) => ({ swimmer, upToDate: new Set<string>() })) : await loadSwimmers(args.names);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return 1;
  }
  const swimmers = roster.map((row) => row.swimmer);
  if (!swimmers.length) {
    console.error("No tracked swimmers to sync.");
    return 1;
  }
  console.log(`Swimmers: ${swimmers.map(logName).join(", ")}`);

  const done = offline ? null : await filesRead(await database());
  const options: CollectOptions = {
    swimmers,
    since: args.since,
    until: args.until,
    log: (line) => console.log(line),
  };
  const runs: SourceRun[] = [];
  const added = new Map<number, number[]>();
  // Files are only marked as read when everyone was looked for in them.
  const wholeRoster = !args.names.length;
  const found: { region: Region; collected: Collected }[] = [];
  // Each region on its own: one site being down never costs the others their update.
  await Promise.all(
    regions.map(async (region) => {
      try {
        const collected = await region.collect({ ...options, readersOf: offline ? undefined : readersFor(roster, region.id, done) });
        if (collected.meetsWithFiles === 0 && collected.failed.length > 0) {
          runs.push({ ...fatalRun(region.id, region.label, "every result file failed"), errors: collected.errors, meetsDiscovered: collected.meetsDiscovered });
          return;
        }
        found.push({ region, collected });
      } catch (error) {
        console.error(`${region.label} failed: ${error instanceof Error ? error.message : error}`);
        runs.push(fatalRun(region.id, region.label, error));
      }
    })
  );
  found.sort((a, b) => regions.indexOf(a.region) - regions.indexOf(b.region));

  // Sort out whose swims these are across every site at once: a second team
  // under the same name can turn up in another region.
  const learned = new Map<number, string>();
  const sorted = sortSwims(found.flatMap(({ collected }) => collected.swims), learned);
  const keep = new Set(sorted.ours);
  for (const { region, collected } of found) {
    const ours = { ...collected, swims: collected.swims.filter((swim) => keep.has(swim)) };
    runs.push(await finish(region.id, region.label, ours, swimmers, args.dryRun, added));
  }
  // Nothing to ask about a swim that's already on the profile.
  const saved = new Map<number, StoredTime[]>();
  if (!offline) for (const id of new Set(sorted.ask.map((swim) => swim.swimmer.id))) saved.set(id, await storedTimes(id));
  sorted.ask = sorted.ask.filter((swim) => !saved.get(swim.swimmer.id)?.some((stored) => sameTimeSwim(stored, swim)));
  if (sorted.ask.length) console.log(`\nheld for the family to check: ${heldSummary(sorted.ask)}`);
  if (sorted.other) console.log(`\nsomeone else with the same name: ${sorted.other} swims left out`);

  for (const run of runs) printRun(run, args.dryRun);
  if (!args.dryRun) {
    const db = await database();
    const held = await holdMatches(db, sorted.ask);
    if (sorted.ask.length && !held) console.warn("Held swims were not saved: run Apply database updates first.");
    if (wholeRoster) {
      for (const { region, collected } of found) {
        await rememberFiles(db, region.id, collected);
        await finishSource(db, region.id, roster, startedAt);
      }
      await rememberClubs(db, learned, startedAt);
      for (const run of runs) {
        await recordRun(db, { source: run.id, ok: !run.fatal, filesRead: run.meetsWithFiles, added: run.inserted });
      }
    }
    await queueNewBests(added);
  }
  const fatal = runs.filter((run) => run.fatal);
  // Shown on the run's page on GitHub. The site's admin page shows it too.
  for (const run of fatal) console.log(`::warning title=${run.label} was not checked::${run.errors[0]}`);
  if (fatal.length === regions.length) {
    console.error("\nSync failed: no region could be checked.");
    return 1;
  }
  console.log(`\nSync complete${args.dryRun ? " (dry run, nothing written)" : ""}.`);
  return 0;
}
