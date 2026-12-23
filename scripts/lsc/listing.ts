/** Shared pieces for reading a results page: table rows, links and meet dates. */

export interface Link {
  text: string;
  href: string;
}

export interface Cell {
  text: string;
  links: Link[];
}

export function plainText(html: string): string {
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|\u00a0|\u200b/gi, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&quot;/gi, '"')
    .replace(/&(?:apos|rsquo|lsquo);/gi, "'")
    .replace(/&(?:ndash|mdash);/gi, "-")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

export function linksIn(html: string, base: string): Link[] {
  return [...html.matchAll(/<a\b[^>]*?\shref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi)].flatMap((match) => {
    const raw = plainText(match[1] ?? match[2] ?? "").replace(/ /g, "%20");
    if (!raw || /^(?:javascript|mailto|tel):/i.test(raw)) return [];
    try {
      return [{ text: plainText(match[3] ?? ""), href: new URL(raw, base).toString() }];
    } catch {
      return [];
    }
  });
}

/** Every table row as cells. A page's layout tables come along; callers only use rows that have a results link. */
export function tableRows(html: string, base: string): Cell[][] {
  return html
    .split(/<tr\b/i)
    .slice(1)
    .map((row) =>
      row
        .split(/<t[dh]\b/i)
        .slice(1)
        .map((cell) => {
          const body = cell.slice(cell.indexOf(">") + 1);
          return { text: plainText(body), links: linksIn(body, base) };
        })
    );
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export const monthOf = (word: string): number => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1;

export function isoDay(year: number, month: number, day: number): string {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (!(month >= 1 && month <= 12) || date.getUTCDate() !== day || date.getUTCMonth() !== month - 1) return "";
  return date.toISOString().slice(0, 10);
}

/** Hy-Tek puts the first day in the file name: "meet-results-…-26sep2026-001.zip". */
export function dayFromFileName(url: string): string {
  const match = decodeURIComponent(url).match(/(?:^|[^0-9])(\d{1,2})(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(20\d{2})/i);
  return match ? isoDay(Number(match[3]), monthOf(match[2]!), Number(match[1])) : "";
}

export interface Days {
  start: string;
  end: string;
}

/**
 * The first and last day in text like "Oct 3-4, 2026", "January 31 - February 1",
 * "July 16, 17, 19, 20" or "31-11/1". `season` is the fall a swim season starts
 * in, for text with no year. `month` is for a table that heads each group with one.
 */
export function parseDays(text: string, season: number, month = 0): Days | null {
  const stated = Number(text.match(/\b(20\d{2})\b/)?.[1] ?? 0);
  const days: Array<{ month: number; day: number }> = [];
  let current = month;
  for (const token of text.replace(/\b20\d{2}\b/g, " ").matchAll(/([A-Za-z]{3,9})|(\d{1,2})\/(\d{1,2})|(\d{1,2})/g)) {
    if (token[1]) current = monthOf(token[1]) || current;
    else if (token[2]) {
      current = Number(token[2]);
      days.push({ month: current, day: Number(token[3]) });
    } else if (current) days.push({ month: current, day: Number(token[4]) });
  }
  if (!days.length) return null;
  const yearOf = (m: number) => stated || (m >= 9 ? season : season + 1);
  const first = days[0]!;
  const last = days[days.length - 1]!;
  const start = isoDay(yearOf(first.month), first.month, first.day);
  let end = isoDay(yearOf(last.month), last.month, last.day);
  // "Dec 30 - Jan 2, 2026": the one year given belongs to the first day.
  if (start && end && end < start && last.month < first.month) end = isoDay(yearOf(last.month) + 1, last.month, last.day);
  return start ? { start, end: end && end >= start ? end : start } : null;
}

/** The fall a season starts in: 2026 for December 2026 and for July 2027. */
export function seasonOn(day: string): number {
  const [year, month] = day.split("-").map(Number);
  return month! >= 9 ? year! : year! - 1;
}

/** Links to a results zip, by file name first: some sites give entry files the same label. */
export function resultZips(cells: Cell[]): Link[] {
  const seen = new Set<string>();
  return cells
    .flatMap((cell) => cell.links)
    .filter(({ text, href }) => {
      const file = decodeURIComponent(new URL(href).pathname.split("/").pop() ?? "");
      if (!/\.zip$/i.test(file) || /(?:meet[-_ ]?)?(?:events?|entries|entry|psych)[-_ ]/i.test(file.replace(/meet[-_ ]?results.*/i, ""))) return false;
      if (seen.has(href)) return false;
      seen.add(href);
      return /results/i.test(file) || /results|cl2|sdif|\btm\b|zip/i.test(text);
    });
}
