/**
 * Southern California (SCS). /results/all-sections lists the latest meets, and
 * each section has its own page. A meet's page has one "SDIF File Download" zip.
 * The site needs its cookie sent back on every request.
 */

import { linksIn, parseDays, plainText } from "../listing";
import type { Session } from "../session";
import { zipRegion, type ListedMeet } from "../zipRegion";

const ORIGIN = "https://www.socalswim.org";
const PAGES = ["all-sections", "coastal", "desert", "eastern", "metro", "orange", "pacific", "southern-california"];
const UPDATED = /\b(?:updated?|corrected|revised)\b/i;

/** The same meet, posted again with corrections, has "updated" or "corrected" somewhere in its name. */
function sameMeet(meet: ListedMeet): string {
  const name = meet.name
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\((?:updated|corrected|revised)[^)]*\)/g, " ")
    .replace(/\b(?:updated?|corrected|revised)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "");
  return `${meet.start}|${name}`;
}

export function parseSocalList(html: string): ListedMeet[] {
  const parts = html.split(/(?=<a\b[^>]*href="\/results\/[a-z-]+\/\d{4}\/\d{1,2}\/\d{1,2}\/)/i).slice(1);
  return parts.flatMap((part) => {
    const link = linksIn(part, ORIGIN)[0];
    const dates = plainText(part).match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\s*-\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (!link?.text || !dates) return [];
    const [, m1, d1, y1, m2, d2, y2] = dates.map(Number) as number[];
    const start = parseDays(`${m1}/${d1} ${y1}`, y1!)?.start;
    const end = parseDays(`${m2}/${d2} ${y2}`, y2!)?.start;
    if (!start || !end) return [];
    const page = link.href;
    return [
      {
        key: page,
        name: link.text,
        start,
        end: end < start ? start : end,
        course: "SCY" as const,
        zip: async (session) => zipOnPage(await session.text(page)),
      },
    ];
  });
}

export function zipOnPage(html: string): string | null {
  return linksIn(html, ORIGIN).find((link) => /\/results\/SDIF\/.+\.zip$/i.test(link.href))?.href ?? null;
}

const spaced = (text: string) => text.replace(/_/g, " ");
const findZip = async (meet: ListedMeet, session: Session) => (typeof meet.zip === "string" ? meet.zip : meet.zip(session));

/** When a meet was posted twice, keep the corrected one. */
export function latestVersions(meets: ListedMeet[]): ListedMeet[] {
  const kept = new Map<string, ListedMeet>();
  for (const meet of meets) {
    const id = sameMeet(meet);
    const known = kept.get(id);
    if (!known) {
      kept.set(id, meet);
      continue;
    }
    const [newer, older] = UPDATED.test(spaced(meet.name)) && !UPDATED.test(spaced(known.name)) ? [meet, known] : [known, meet];
    // Some corrected postings never get a file; use the first one then.
    kept.set(id, { ...newer, zip: async (session) => (await findZip(newer, session)) ?? findZip(older, session) });
  }
  return [...kept.values()];
}

export const southernCalifornia = zipRegion({
  id: "southern-california",
  lscCode: "SCS",
  label: "Southern California Swimming",
  async list(session) {
    const meets = new Map<string, ListedMeet>();
    const problems: string[] = [];
    // One at a time: the first answer sets the cookie the rest need.
    for (const page of PAGES) {
      try {
        const found = parseSocalList(await session.text(`${ORIGIN}/results/${page}`));
        if (!found.length) problems.push(`/results/${page} listed no meets`);
        for (const meet of found) meets.set(meet.key, meet);
      } catch (error) {
        problems.push(`/results/${page}: ${error instanceof Error ? error.message : error}`);
      }
    }
    return { meets: latestVersions([...meets.values()]), listed: meets.size, problems };
  },
});
