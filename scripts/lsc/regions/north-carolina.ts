/**
 * North Carolina (NC). The meet database at swimnc.com holds every meet since
 * 2007. Asked for meets that have "TM Results", newest first, 100 at a time.
 */

import { isoDay, linksIn, plainText } from "../listing";
import { zipRegion, type ListedMeet, type Listing } from "../zipRegion";

const BASE = "https://www.swimnc.com/swimnc_meets/";
const PER_PAGE = 100;
const MAX_PAGES = 6;

export function listUrl(page: number): string {
  const query = new URLSearchParams({
    SortField: "9",
    SortDirection: "desc",
    RecordsPerPage: String(PER_PAGE),
    FirstRecord: String(page * PER_PAGE + 1),
    "FilterAnd[1]": "and",
    "FilterField[1]": "14",
    "FilterOperator[1]": "not-equal-to",
    "FilterValue[1]": "--",
  });
  return `${BASE}events_view.php?${query}`;
}

export function parseCarolinaList(html: string): Listing {
  const meets: ListedMeet[] = [];
  let listed = 0;
  for (const row of html.split(/<tr\b/i).slice(1)) {
    const links = linksIn(row, BASE);
    // The sanction due date comes first, so the last two dates are the meet's.
    const dates = [...plainText(row).matchAll(/\b(\d{2})\/(\d{2})\/(\d{4})\b/g)].map((d) => isoDay(Number(d[3]), Number(d[1]), Number(d[2])));
    const name = links.find((l) => /SelectedID=\d+/.test(l.href) && /[a-z]/i.test(l.text) && !/^(?:SC|LC) \d{2}/.test(l.text))?.text;
    if (!name || dates.length < 2) continue;
    listed += 1;
    const zip = links.find((l) => /[?&]f=results_file\b/.test(l.href));
    const [start, end] = dates.slice(-2) as [string, string];
    if (!zip || !start || !end) continue;
    meets.push({
      key: zip.href,
      name,
      start,
      end: end < start ? start : end,
      course: /LC (?:19|2\d)\b/.test(plainText(row)) ? "LCM" : "SCY",
      zip: zip.href,
    });
  }
  return { meets, listed };
}

export const northCarolina = zipRegion({
  id: "north-carolina",
  lscCode: "NC",
  label: "North Carolina Swimming",
  async list(session, { since }) {
    const out: Listing = { meets: [], listed: 0, problems: [] };
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const found = parseCarolinaList(await session.text(listUrl(page)));
      out.meets.push(...found.meets);
      out.listed += found.listed;
      const oldest = found.meets[found.meets.length - 1];
      if (!oldest || oldest.start < since) return out;
    }
    out.problems!.push(`stopped after ${MAX_PAGES} pages, before ${since}`);
    return out;
  },
});
