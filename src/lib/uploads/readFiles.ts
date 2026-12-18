import { parseCsv } from "../race/csv";
import { parseHyTek } from "../race/hytek";
import type { ParsedSwim } from "../race/types";

export interface ReadResult {
  swims: ParsedSwim[];
  /** One line per file read, e.g. "results.hy3: 412 swims". */
  notes: string[];
  errors: string[];
}

const RESULT_FILE = /\.(hy3|cl2|sd3|txt|csv)$/i;

function decode(bytes: Uint8Array): string {
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  // Hy-Tek files are often Windows-1252; fall back when UTF-8 shows replacement marks.
  return utf8.includes("\uFFFD") ? new TextDecoder("windows-1252").decode(bytes) : utf8;
}

function parseOne(name: string, text: string, out: ReadResult): void {
  const report = /\.csv$/i.test(name) ? parseCsv(text) : parseHyTek(text, name);
  if (report.swims.length) {
    out.swims.push(...report.swims);
    out.notes.push(`${name}: ${report.swims.length} swims`);
  } else {
    out.errors.push(`${name}: ${report.errors[0] ?? "no results found"}`);
  }
}

/**
 * Read results files in the browser: Hy-Tek .hy3, SDIF .cl2/.sd3, Meet
 * Manager text, CSV, or a .zip of any of them (how most meets send results).
 */
export async function readResultFiles(files: File[]): Promise<ReadResult> {
  const out: ReadResult = { swims: [], notes: [], errors: [] };
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (/\.zip$/i.test(file.name) || (bytes[0] === 0x50 && bytes[1] === 0x4b)) {
      const { unzipSync } = await import("fflate");
      let entries: Record<string, Uint8Array>;
      try {
        entries = unzipSync(bytes, { filter: (f) => RESULT_FILE.test(f.name) && f.originalSize < 50_000_000 });
      } catch {
        out.errors.push(`${file.name}: couldn't open this zip`);
        continue;
      }
      const names = Object.keys(entries);
      // Prefer HY3 (it has splits) over CL2 when a zip has both.
      const hy3 = names.filter((n) => /\.hy3$/i.test(n));
      const chosen = hy3.length ? hy3 : names;
      if (!chosen.length) out.errors.push(`${file.name}: no .hy3, .cl2, .sd3, .txt, or .csv inside`);
      for (const name of chosen) parseOne(`${file.name} › ${name.split("/").pop()}`, decode(entries[name]!), out);
    } else if (/\.pdf$/i.test(file.name)) {
      out.errors.push(`${file.name}: PDFs can't be read. Ask the meet for the Hy-Tek results (.zip, .hy3, or .cl2).`);
    } else {
      parseOne(file.name, decode(bytes), out);
    }
  }
  return out;
}
