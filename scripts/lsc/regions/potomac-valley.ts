/**
 * Potomac Valley (PV). One page per season, /results-2627, with a row per meet:
 * dates, name, a results PDF and a "TM Results" zip. Sites of one meet follow
 * it in rows with no date.
 */

import { parseDays, resultZips, seasonOn, tableRows, type Days } from "../listing";
import { zipRegion, type ListedMeet, type Listing } from "../zipRegion";

const ORIGIN = "https://www.pvswim.org";

export function parsePotomacList(html: string, season: number): Listing {
  const meets: ListedMeet[] = [];
  let listed = 0;
  let days: Days | null = null;
  for (const cells of tableRows(html, ORIGIN)) {
    if (cells.length < 3) continue;
    const name = cells[1]!.text;
    if (cells[0]!.text) days = parseDays(cells[0]!.text, season) ?? days;
    if (!name) continue;
    listed += 1;
    if (!days) continue;
    for (const zip of resultZips(cells)) {
      meets.push({ key: zip.href, name, ...days, course: /\bLC\b|long course|\bLCM\b/i.test(name) || summer(days.start) ? "LCM" : "SCY", zip: zip.href });
    }
  }
  return { meets, listed };
}

const summer = (day: string) => ["05", "06", "07", "08"].includes(day.slice(5, 7));

export const potomacValley = zipRegion({
  id: "potomac-valley",
  lscCode: "PV",
  label: "Potomac Valley Swimming",
  async list(session, { since, until }) {
    const out: Listing = { meets: [], listed: 0, problems: [] };
    const last = seasonOn(until);
    for (let season = seasonOn(since); season <= last; season += 1) {
      const page = `results-${String(season).slice(2)}${String(season + 1).slice(2)}`;
      try {
        const html = await session.text(`${ORIGIN}/${page}`);
        const found = parsePotomacList(html, season);
        const onPage = new Set(html.match(/https?:[^"'\s<>]+tm\/[^"'\s<>]+\.zip/gi) ?? []).size;
        if (found.meets.length < onPage) out.problems!.push(`${page}: read ${found.meets.length} of ${onPage} result links`);
        out.meets.push(...found.meets);
        out.listed += found.listed;
      } catch (error) {
        // In September the new season's page may not be up yet.
        out.problems!.push(`${page}: ${error instanceof Error ? error.message : error}`);
      }
    }
    return out;
  },
});
