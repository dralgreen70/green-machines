import { unzipSync } from "fflate";

/**
 * Pick the results out of a meet zip. Some sites post entry and event files
 * next to the results, under the same kind of name, so this looks at what is
 * inside each file, not what it's called.
 */

export interface ZipFile {
  name: string;
  text: string;
}

export interface ZipContents {
  /** Results files, best format only: .hy3 has splits and full meet names, so .cl2/.sd3 is the fallback. */
  results: ZipFile[];
  /** Text or CSV files, when there is no Hy-Tek file. */
  others: ZipFile[];
  pdfs: Array<{ name: string; bytes: Uint8Array }>;
  /** Why there are no results: only files from before the meet, or nothing we read. */
  problem: "entries" | "empty" | "broken" | null;
}

const MAX_FILE = 60_000_000;

export function decodeResults(bytes: Uint8Array): string {
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  // Hy-Tek files are often Windows-1252; fall back when UTF-8 shows replacement marks.
  return utf8.includes("\uFFFD") ? new TextDecoder("windows-1252").decode(bytes) : utf8;
}

/** Does this Hy-Tek file hold swims, or only entries and events? */
export function holdsResults(text: string): boolean {
  for (const line of text.split(/\r?\n/)) {
    const code = line.slice(0, 2).toUpperCase();
    // F2 is a relay result: a relay-only meet has nothing for us, but it was read.
    if ((code === "E2" || code === "F2") && /\d\.\d{2}/.test(line)) return true;
    // SDIF: prelim, swim-off and final times. The seed, before them, doesn't count.
    if (code === "D0" && /\d\.\d{2}/.test(`${line.slice(97, 105)} ${line.slice(106, 114)} ${line.slice(115, 123)}`)) return true;
  }
  return false;
}

export function readZip(bytes: Uint8Array, depth = 0): ZipContents {
  const none: ZipContents = { results: [], others: [], pdfs: [], problem: "empty" };
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, {
      filter: (f) => /\.(hy3|cl2|sd3|txt|csv|tsv|pdf|hyv|ev3|zip)$/i.test(f.name) && !f.name.includes("__MACOSX") && f.originalSize < MAX_FILE,
    });
  } catch {
    return { ...none, problem: "broken" };
  }
  const base = (name: string) => name.split("/").pop() || name;
  const named = (pattern: RegExp) => Object.keys(entries).filter((n) => pattern.test(n));
  const read = (names: string[]) => names.map((n) => ({ name: base(n), text: decodeResults(entries[n]!) }));

  const hytek = [read(named(/\.hy3$/i)), read(named(/\.(cl2|sd3)$/i))];
  const results = hytek.map((files) => files.filter((f) => holdsResults(f.text))).find((files) => files.length) ?? [];
  // A zip of zips: one per session, or a folder zipped again by a mail app.
  if (!results.length && depth === 0) {
    for (const name of named(/\.zip$/i)) {
      const inner = readZip(entries[name]!, 1);
      results.push(...inner.results);
    }
  }
  const others = results.length ? [] : read(named(/\.(txt|csv|tsv)$/i));
  const pdfs = results.length ? [] : named(/\.pdf$/i).map((n) => ({ name: base(n), bytes: entries[n]! }));
  const before = hytek.some((files) => files.length) || named(/\.(hyv|ev3)$/i).length > 0;
  return {
    results: results.sort((a, b) => b.text.length - a.text.length),
    others,
    pdfs,
    problem: results.length || others.length || pdfs.length ? null : before ? "entries" : "empty",
  };
}
