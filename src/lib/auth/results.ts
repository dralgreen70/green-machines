import { prisma } from "@/lib/prisma";
import { isMissingTable } from "./viewer";

export interface ResultsInfo {
  clubs: string[];
  aliases: string[];
  /** Results under this name for another team, waiting for a yes or no. */
  held: Array<{ team: string; swims: number; meets: string[] }>;
}

/** Team, other names and results to check, for swimmers this account manages. Null until the tables exist. */
export async function resultsInfo(ids: number[]): Promise<Map<number, ResultsInfo> | null> {
  try {
    const [sources, held] = await Promise.all([
      prisma.swimmerSource.findMany({ where: { swimmerId: { in: ids } } }),
      prisma.heldMatch.findMany({ where: { swimmerId: { in: ids }, status: "open" }, orderBy: { meetDate: "desc" } }),
    ]);
    return new Map(
      ids.map((id) => {
        const source = sources.find((s) => s.swimmerId === id);
        const teams = new Map<string, ResultsInfo["held"][number]>();
        for (const h of held.filter((h) => h.swimmerId === id)) {
          const team = teams.get(h.team) ?? { team: h.team, swims: 0, meets: [] };
          team.swims += h.swims;
          team.meets.push(h.meetName);
          teams.set(h.team, team);
        }
        return [id, { clubs: source?.clubs ?? [], aliases: source?.aliases ?? [], held: [...teams.values()] }];
      })
    );
  } catch (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
}

export async function manages(userId: number, swimmerId: number): Promise<boolean> {
  return (await prisma.guardian.findUnique({ where: { userId_swimmerId: { userId, swimmerId } }, select: { swimmerId: true } })) != null;
}
