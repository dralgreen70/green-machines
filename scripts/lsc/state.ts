/**
 * What the sync remembers between checks: which files it has read, each
 * swimmer's teams, results waiting for a family's yes, and when each site was
 * last checked. Every function copes with the tables not existing yet, in
 * which case the sync reads every file and holds nothing, as it used to.
 */

import type { PrismaClient } from "@prisma/client";
import type { Collected, LscSwim, TrackedSwimmer } from "./types";

/** Results are often corrected in the days after a meet, so recent files are read again. */
export const RECHECK_DAYS = 14;

export interface RosterRow {
  swimmer: TrackedSwimmer;
  /** Sites with nothing left to catch up on. On the rest, read every file: the swimmer is new, or their team or birth month changed. */
  upToDate: Set<string>;
}

function missing(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2021";
}

async function orElse<T>(work: Promise<T>, fallback: T): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (missing(error)) return fallback;
    throw error;
  }
}

export async function loadRoster(db: PrismaClient): Promise<RosterRow[]> {
  const rows = await db.swimmer.findMany({ select: { id: true, firstName: true, lastName: true }, orderBy: { id: "asc" } });
  const sources = new Map((await orElse(db.swimmerSource.findMany(), [])).map((s) => [s.swimmerId, s]));
  const cuts = new Map((await orElse(db.swimmerCuts.findMany(), [])).map((c) => [c.swimmerId, c]));
  const reads = await orElse(db.sourceRead.findMany(), []);
  return rows.map((row) => {
    const source = sources.get(row.id);
    const birth = cuts.get(row.id);
    const changed = Math.max(source?.updatedAt.getTime() ?? 0, birth?.updatedAt.getTime() ?? 0);
    return {
      swimmer: {
        ...row,
        aliases: source?.aliases ?? [],
        clubs: source?.clubs ?? [],
        ...(birth && { birth: { month: birth.birthMonth, year: birth.birthYear } }),
      },
      upToDate: new Set(reads.filter((r) => r.swimmerId === row.id && r.readAt.getTime() >= changed).map((r) => r.source)),
    };
  });
}

/** Keys of files already read, or null when that isn't being tracked yet. */
export async function filesRead(db: PrismaClient): Promise<Set<string> | null> {
  const rows = await orElse<{ key: string }[] | null>(db.syncFile.findMany({ select: { key: true } }), null);
  return rows && new Set(rows.map((r) => r.key));
}

/** Who to look for in a file: everyone if it's new or recent, otherwise only swimmers who need every file. */
export function readersFor(roster: RosterRow[], source: string, done: Set<string> | null, now = new Date()) {
  const everyone = roster.map((r) => r.swimmer);
  const catchingUp = roster.filter((r) => !r.upToDate.has(source)).map((r) => r.swimmer);
  const settled = new Date(now.getTime() - RECHECK_DAYS * 86_400_000).toISOString().slice(0, 10);
  return (key: string, meetEnd: string) => (done?.has(key) && meetEnd < settled ? catchingUp : everyone);
}

export async function rememberFiles(db: PrismaClient, source: string, collected: Collected): Promise<void> {
  await orElse(
    (async () => {
      await db.syncFile.createMany({ data: collected.read.map((key) => ({ key, source })), skipDuplicates: true });
      // A file that failed this time is tried again next time, for everyone.
      if (collected.failed.length) await db.syncFile.deleteMany({ where: { key: { in: collected.failed } } });
    })(),
    undefined
  );
}

/** Save results that may be another swimmer's, for the family to look at. Returns false if they can't be kept. */
export async function holdMatches(db: PrismaClient, held: LscSwim[]): Promise<boolean> {
  const groups = new Map<string, { swimmerId: number; team: string; meetName: string; meetDate: Date; swims: number }>();
  for (const swim of held) {
    const team = (swim.teamName || swim.team || "no team listed").slice(0, 100);
    const key = `${swim.swimmer.id}|${team}|${swim.meetName}`;
    const group = groups.get(key);
    if (group) group.swims += 1;
    else groups.set(key, { swimmerId: swim.swimmer.id, team, meetName: swim.meetName, meetDate: new Date(`${swim.date}T12:00:00Z`), swims: 1 });
  }
  return orElse(
    db.heldMatch.createMany({ data: [...groups.values()], skipDuplicates: true }).then(() => true),
    false
  );
}

/** Remember that everyone has had every file on this site read. */
export async function finishSource(db: PrismaClient, source: string, roster: RosterRow[], startedAt: Date): Promise<void> {
  await orElse(
    (async () => {
      for (const { swimmer, upToDate } of roster) {
        if (upToDate.has(source)) continue;
        // startedAt, so a team the family typed in during the run still triggers another full read.
        await db.sourceRead.upsert({
          where: { swimmerId_source: { swimmerId: swimmer.id, source } },
          create: { swimmerId: swimmer.id, source, readAt: startedAt },
          update: { readAt: startedAt },
        });
      }
    })(),
    undefined
  );
}

/** Keep the teams we worked out. Their date stays old: learning a team is no reason to read everything again. */
export async function rememberClubs(db: PrismaClient, learned: Map<number, string>, startedAt: Date): Promise<void> {
  await orElse(
    (async () => {
      for (const [swimmerId, club] of learned) {
        await db.swimmerSource.upsert({
          where: { swimmerId },
          create: { swimmerId, clubs: [club], updatedAt: startedAt },
          update: { clubs: { push: club } },
        });
      }
    })(),
    undefined
  );
}

export async function recordRun(db: PrismaClient, run: { source: string; ok: boolean; filesRead: number; added: number }): Promise<void> {
  await orElse(db.syncRun.create({ data: run }).then(() => undefined), undefined);
}
