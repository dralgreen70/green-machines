/**
 * Ohio (OH) and Metropolitan New York (MR). Both keep one GoMotion page per
 * season with a table of meets, each with a results PDF and a Hy-Tek zip. The
 * season pages are found from the site's own menu, so a new season is picked
 * up without a change here.
 */

import { dayFromFileName, linksIn, monthOf, parseDays, resultZips, seasonOn, tableRows, type Cell } from "../listing";
import type { Session } from "../session";
import { zipRegion, type ListedMeet, type Listing } from "../zipRegion";

const ORIGIN = "https://www.gomotionapp.com";

interface SeasonPage {
  url: string;
  title: string;
}

interface Layout {
  /** Page whose menu links to the season pages. */
  menu: string;
  isSeason: (title: string) => boolean;
  /** Used if the menu can't be read. */
  known: SeasonPage[];
  name: (cells: Cell[]) => string;
}

/** "2026-2027 SC" starts in fall 2026; "2026 LC" is the summer of the season that began in 2025. */
export function seasonOfTitle(title: string, fallback: number): number {
  const year = Number(title.match(/\b(20\d{2})\b/)?.[1] ?? 0);
  if (!year) return fallback;
  return /\bLC\b|long course/i.test(title) ? year - 1 : year;
}

export function parseGoMotionTable(html: string, title: string, name: Layout["name"], fallbackSeason: number): Listing {
  const season = seasonOfTitle(title, fallbackSeason);
  const long = /\bLC\b|long course/i.test(title);
  const meets: ListedMeet[] = [];
  let listed = 0;
  let month = 0;
  for (const cells of tableRows(html, ORIGIN)) {
    const first = cells[0]?.text ?? "";
    // A heading row: "OCTOBER".
    if (/^[A-Za-z]+$/.test(first) && monthOf(first) && !cells.some((c) => c.links.length)) {
      month = monthOf(first);
      continue;
    }
    const zips = resultZips(cells);
    if (/\d/.test(first) && cells.some((c) => c.links.length)) listed += 1;
    if (!zips.length) continue;
    const typed = parseDays(first, season, month);
    for (const zip of zips) {
      // The file has the day it was really swum; the table can be out of date ("Now 10/3").
      const filed = dayFromFileName(zip.href);
      const start = filed || typed?.start;
      if (!start) continue;
      const end = typed && typed.start === start ? typed.end : start;
      meets.push({ key: zip.href, name: name(cells) || "Meet", start, end, course: long ? "LCM" : "SCY", zip: zip.href });
    }
  }
  return { meets, listed };
}

async function seasonPages(session: Session, layout: Layout, problems: string[]): Promise<SeasonPage[]> {
  try {
    const found = linksIn(await session.text(layout.menu), ORIGIN).filter((link) => layout.isSeason(link.text));
    const pages = [...new Map(found.map((link) => [link.href.split("#")[0]!, link.text])).entries()].map(([url, title]) => ({ url, title }));
    if (pages.length) return pages;
    problems.push("no season pages in the menu, using the last known ones");
  } catch (error) {
    problems.push(`menu: ${error instanceof Error ? error.message : error}`);
  }
  return layout.known;
}

function gomotion(config: { id: string; lscCode: string; label: string }, layout: Layout) {
  return zipRegion({
    ...config,
    async list(session, { until }) {
      const out: Listing = { meets: [], listed: 0, problems: [] };
      for (const page of await seasonPages(session, layout, out.problems!)) {
        try {
          const found = parseGoMotionTable(await session.text(page.url), page.title, layout.name, seasonOn(until));
          if (!found.meets.length) out.problems!.push(`${page.title}: no results found`);
          out.meets.push(...found.meets);
          out.listed += found.listed;
        } catch (error) {
          out.problems!.push(`${page.title}: ${error instanceof Error ? error.message : error}`);
        }
      }
      return out;
    },
  });
}

export const ohioName = (cells: Cell[]) => cells[2]?.text ?? "";
/** The meet's name is the link; the sessions and pool follow it. */
export const metroName = (cells: Cell[]) => (cells[3]?.links.find((l) => l.text)?.text ?? cells[3]?.text ?? "").replace(/[*†\s]+$/, "");

export const ohio = gomotion(
  { id: "ohio", lscCode: "OH", label: "Ohio Swimming" },
  {
    menu: `${ORIGIN}/team/czohlsc/page/meets`,
    isSeason: (title) => /\b20\d{2}\b.*\b(?:SC|LC)\b.*results/i.test(title),
    known: [
      { url: `${ORIGIN}/team/czohlsc/page/meets/25-26-sc-scheduleresults`, title: "2026-2027 SC Schedule/Results" },
      { url: `${ORIGIN}/team/czohlsc/page/meets/2026-lc-schedule--results`, title: "2026 LC Schedule / Results" },
    ],
    name: ohioName,
  }
);

export const metropolitan = gomotion(
  { id: "metropolitan", lscCode: "MR", label: "Metropolitan Swimming" },
  {
    menu: `${ORIGIN}/team/mrlsc/page/meet-central`,
    isSeason: (title) => /^20\d{2}(?:\s*-\s*20\d{2})?\s+(?:SC|LC)$/i.test(title),
    known: [
      { url: `${ORIGIN}/team/mrlsc/page/system/res/230784`, title: "2026-2027 SC" },
      { url: `${ORIGIN}/team/mrlsc/page/meet-central/2026-lc`, title: "2026 LC" },
    ],
    name: metroName,
  }
);
