import { prisma } from "@/lib/prisma";
import { isMissingTable } from "@/lib/auth/viewer";

/** The results sites we check, and when. Keep in step with scripts/lsc/registry.ts and sync-times.yml. */
export const SOURCES: Record<string, string> = {
  pacific: "Pacific",
  "north-texas": "North Texas",
  "southern-california": "Southern California",
  "potomac-valley": "Potomac Valley",
  "north-carolina": "North Carolina",
  ohio: "Ohio",
  metropolitan: "Metropolitan (New York)",
};
export const CHECK_DAYS = "Monday and Thursday";
/** Checks run at most four days apart, so longer than this means one was missed. */
export const LATE_AFTER_DAYS = 5;

export interface SyncStatus {
  /** The latest check that worked. Null before the first one. */
  checkedAt: string | null;
  /** Every check has stopped. */
  late: boolean;
  /** Regions the latest checks couldn't reach, by name. */
  behind: string[];
  sources: Array<{ id: string; label: string; lastGood: string | null; failing: boolean }>;
}

interface Run {
  source: string;
  ok: boolean;
  finishedAt: Date;
}

export function statusFrom(runs: Run[], now = new Date()): SyncStatus {
  const sources = Object.entries(SOURCES).map(([id, label]) => {
    const mine = runs.filter((r) => r.source === id).sort((a, b) => b.finishedAt.getTime() - a.finishedAt.getTime());
    const good = mine.find((r) => r.ok);
    return { id, label, lastGood: good?.finishedAt.toISOString() ?? null, failing: mine.length > 0 && !mine[0]!.ok };
  });
  const old = (iso: string) => now.getTime() - Date.parse(iso) > LATE_AFTER_DAYS * 86_400_000;
  const good = sources.flatMap((s) => (s.lastGood ? [s.lastGood] : [])).sort();
  const checkedAt = good[good.length - 1] ?? null;
  const late = checkedAt != null && old(checkedAt);
  return {
    checkedAt,
    late,
    behind: late || !checkedAt ? [] : sources.filter((s) => !s.lastGood || old(s.lastGood)).map((s) => s.label),
    sources,
  };
}

export async function syncStatus(): Promise<SyncStatus> {
  try {
    const runs = await Promise.all(
      Object.keys(SOURCES).flatMap((source) => [
        prisma.syncRun.findFirst({ where: { source }, orderBy: { finishedAt: "desc" } }),
        prisma.syncRun.findFirst({ where: { source, ok: true }, orderBy: { finishedAt: "desc" } }),
      ])
    );
    return statusFrom(runs.filter((r) => r != null));
  } catch (error) {
    if (isMissingTable(error)) return statusFrom([]);
    throw error;
  }
}
