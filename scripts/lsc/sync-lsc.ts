/**
 * Run the public LSC results sync.
 *
 *   npx tsx scripts/sync-lsc.ts
 *   npx tsx scripts/sync-lsc.ts --dry-run --swimmers "Madyson Green,Lilly Green,Sydney Steiger"
 *   npx tsx scripts/sync-lsc.ts --since 2026-03-01 --source pacific
 *
 * Dry-run discovers and parses the live sites and prints what it would write.
 * It does not open a database connection. Without --dry-run, tracked swimmers
 * come from Postgres and new swims are inserted. A swim we already have
 * (sameSwim) is not inserted again; missing splits are backfilled.
 *
 * The process exits non-zero when a source cannot fetch its meet list, so a
 * broken weekly run is not reported as success.
 */

import { collapseRounds, noonUtc, planSwims, type StoredTime } from "./dedupe";
import { withHints } from "./matcher";
import { collectNorthTexas } from "./ntswim";
import { collectPacific } from "./pacswim";
import type { CollectOptions, LscSwim, SourceRun, SwimmerRun, TrackedSwimmer } from "./types";

interface Args {
  dryRun: boolean;
  since: string;
  until: string;
  source: "all" | "pacific" | "north-texas";
  names: { firstName: string; lastName: string }[];
}

interface Collected {
  meetsDiscovered: number;
  meetsWithFiles: number;
  swims: LscSwim[];
  errors: string[];
}

export function defaultSince(now = new Date()): string {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  if (month === 1) return `${year - 1}-12-01`;
  return `${year}-01-01`;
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
    source: "all",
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
      const source = next.toLowerCase();
      if (source === "pacific" || source === "pac" || source === "pacswim") args.source = "pacific";
      else if (source === "north-texas" || source === "nt" || source === "ntswim") args.source = "north-texas";
      else if (source === "all") args.source = "all";
      else throw new Error(`Unknown --source ${next}. Use pacific, north-texas, or all.`);
      index += 1;
    } else if (flag === "--swimmers" && next) {
      args.names = parseSwimmerList(next);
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

async function loadSwimmers(names: { firstName: string; lastName: string }[]): Promise<TrackedSwimmer[]> {
  const { readDatabaseUrlFromEnv } = await import("../database-url");
  const databaseUrl = readDatabaseUrlFromEnv();
  if (!databaseUrl.ok) throw new Error(databaseUrl.message);
  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();
  try {
    const rows = await prisma.swimmer.findMany({ orderBy: { id: "asc" } });
    const tracked = rows.map((row) => withHints({ id: row.id, firstName: row.firstName, lastName: row.lastName }));
    if (!names.length) return tracked;
    const wanted = new Set(names.map((name) => `${name.firstName.toLowerCase()}|${name.lastName.toLowerCase()}`));
    return tracked.filter((swimmer) => wanted.has(`${swimmer.firstName.toLowerCase()}|${swimmer.lastName.toLowerCase()}`));
  } finally {
    await prisma.$disconnect();
  }
}

async function storedTimes(swimmerId: number): Promise<StoredTime[]> {
  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();
  try {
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
  } finally {
    await prisma.$disconnect();
  }
}

/** Returns the ids of the swims it added. */
async function applyPlans(swimmerId: number, plans: ReturnType<typeof planSwims>): Promise<number[]> {
  const added: number[] = [];
  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();
  try {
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
  } finally {
    await prisma.$disconnect();
  }
  return added;
}

/**
 * Note new bests for the people who manage or follow each swimmer; the site
 * emails them. A problem here never fails the sync: the times are already in.
 */
async function queueNewBests(added: Map<number, number[]>): Promise<void> {
  if (![...added.values()].some((ids) => ids.length)) return;
  const { PrismaClient } = await import("@prisma/client");
  const { queuePbRecaps } = await import("../../src/lib/pb/queue");
  const prisma = new PrismaClient();
  try {
    let queued = 0;
    for (const [swimmerId, ids] of added) queued += await queuePbRecaps(prisma, swimmerId, ids);
    console.log(`\nnew PB emails queued: ${queued}`);
  } catch (error) {
    const missing = (error as { code?: unknown } | null)?.code === "P2021";
    console.warn(missing ? "\nPB emails skipped: run Apply database updates first." : `\nPB emails skipped: ${error instanceof Error ? error.message : error}`);
  } finally {
    await prisma.$disconnect();
  }
}

function swimmerRuns(swims: LscSwim[], roster: TrackedSwimmer[]): SwimmerRun[] {
  const byName = new Map<string, SwimmerRun>();
  for (const swimmer of roster) {
    byName.set(`${swimmer.firstName} ${swimmer.lastName}`, { name: `${swimmer.firstName} ${swimmer.lastName}`, meets: [] });
  }
  for (const swim of collapseRounds(swims)) {
    const name = `${swim.swimmer.firstName} ${swim.swimmer.lastName}`;
    const run = byName.get(name) ?? { name, meets: [] };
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

function fatalRun(id: string, label: string, error: unknown): SourceRun {
  const message = error instanceof Error ? error.message : String(error);
  return {
    id,
    label,
    meetsDiscovered: 0,
    meetsWithFiles: 0,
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
  console.log(`meets with files: ${run.meetsWithFiles}`);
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
                              [--source pacific|north-texas|all]

--dry-run parses the live public sites and prints the summary without a database.
`;

export async function runLscSync(argv: string[]): Promise<number> {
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
  console.log(`Source: ${args.source}`);

  let swimmers: TrackedSwimmer[];
  try {
    swimmers = args.dryRun ? swimmersFromNames(args.names) : await loadSwimmers(args.names);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return 1;
  }
  if (!swimmers.length) {
    console.error(args.dryRun ? 'Name at least one swimmer with --swimmers "First Last".' : "No tracked swimmers to sync.");
    return 1;
  }
  console.log(`Swimmers: ${swimmers.map((swimmer) => `${swimmer.firstName} ${swimmer.lastName}`).join(", ")}`);

  const options: CollectOptions = {
    swimmers,
    since: args.since,
    until: args.until,
    log: (line) => console.log(line),
  };
  const runs: SourceRun[] = [];
  const added = new Map<number, number[]>();
  const jobs: { id: string; label: string; collect: () => Promise<Collected> }[] = [];
  if (args.source !== "north-texas") jobs.push({ id: "pacific", label: "Pacific Swimming", collect: () => collectPacific(options) });
  if (args.source !== "pacific") jobs.push({ id: "north-texas", label: "North Texas Swimming", collect: () => collectNorthTexas(options) });

  for (const job of jobs) {
    try {
      const collected = await job.collect();
      if (collected.meetsWithFiles === 0 && collected.errors.length > 0 && collected.swims.length === 0) {
        runs.push({ ...fatalRun(job.id, job.label, "every result file failed"), errors: collected.errors, meetsDiscovered: collected.meetsDiscovered });
        continue;
      }
      runs.push(await finish(job.id, job.label, collected, swimmers, args.dryRun, added));
    } catch (error) {
      console.error(`${job.label} failed: ${error instanceof Error ? error.message : error}`);
      runs.push(fatalRun(job.id, job.label, error));
    }
  }

  for (const run of runs) printRun(run, args.dryRun);
  if (!args.dryRun) await queueNewBests(added);
  const fatal = runs.filter((run) => run.fatal);
  if (fatal.length) {
    console.error(`\nSync failed: ${fatal.map((run) => run.label).join(", ")}.`);
    return 1;
  }
  console.log(`\nSync complete${args.dryRun ? " (dry run, nothing written)" : ""}.`);
  return 0;
}
