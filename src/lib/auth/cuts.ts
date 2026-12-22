import { prisma } from "@/lib/prisma";
import { ageGroupFor, ageOn, type AgeGroup, type CutTable } from "@/lib/standards";
import { isMissingTable } from "./viewer";

/**
 * What a swimmer's family told us so cuts can be looked up: which table, and
 * the birth month (never the day). Only ever sent to the swimmer's own family.
 */
export interface CutProfile {
  table: CutTable;
  month: number;
  year: number;
}

/** Check typed values. Null when they make no sense. */
export function readCutProfile(input: { table?: unknown; month?: unknown; year?: unknown }, now = new Date()): CutProfile | null {
  const month = Number(input.month);
  const year = Number(input.year);
  if (input.table !== "girls" && input.table !== "boys") return null;
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year)) return null;
  const age = ageOn({ month, year }, now);
  return age >= 3 && age <= 99 ? { table: input.table, month, year } : null;
}

/** Cut profiles for these swimmers; empty until the table exists. */
export async function cutProfiles(ids: number[] | "all"): Promise<Map<number, CutProfile>> {
  if (ids !== "all" && !ids.length) return new Map();
  try {
    const rows = await prisma.swimmerCuts.findMany({ where: ids === "all" ? {} : { swimmerId: { in: ids } } });
    return new Map(
      rows.flatMap((r) =>
        r.cutTable === "girls" || r.cutTable === "boys"
          ? [[r.swimmerId, { table: r.cutTable, month: r.birthMonth, year: r.birthYear }] as [number, CutProfile]]
          : []
      )
    );
  } catch (error) {
    if (isMissingTable(error)) return new Map();
    throw error;
  }
}

/** The table and age group on a day, or null over 18. */
export function cutGroup(profile: CutProfile, on: string | Date = new Date()): { table: CutTable; ageGroup: AgeGroup } | null {
  const ageGroup = ageGroupFor(ageOn(profile, on));
  return ageGroup ? { table: profile.table, ageGroup } : null;
}
