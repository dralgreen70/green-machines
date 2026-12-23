import { parseAnyTimes } from "../race/importTimes";
import type { ParsedSwim, ParseReport } from "../race/types";

export interface ReadResult {
  swims: ParsedSwim[];
  /** One line per file read, e.g. "results.hy3: 412 swims". */
  notes: string[];
  errors: string[];
}

const ZIP_PROBLEM = {
  entries: "this has the events or entries from before the meet, not the results. Look for a file called \"Meet Results\"",
  empty: "no results inside (.hy3, .cl2, .sd3, .txt, .csv or .pdf)",
  broken: "couldn't open this zip",
};

const MAX_PDF = 40_000_000;

function add(name: string, report: ParseReport, out: ReadResult): void {
  if (report.swims.length) {
    out.swims.push(...report.swims);
    out.notes.push(`${name}: ${report.swims.length} swims`);
  } else {
    out.errors.push(`${name}: ${report.errors[0] ?? "no results found"}`);
  }
}

async function addPdf(name: string, bytes: Uint8Array, out: ReadResult): Promise<void> {
  if (bytes.length > MAX_PDF) {
    out.errors.push(`${name}: this PDF is too big to read here`);
    return;
  }
  // Loaded only when someone adds a PDF. Read on the device, like every other file.
  const { parseMeetPdf } = await import("../race/meetPdf");
  const report = await parseMeetPdf(bytes);
  add(name, report, out);
  out.notes.push(...report.warnings);
}

/**
 * Read results files in the browser: Hy-Tek .hy3, SDIF .cl2/.sd3, Meet
 * Manager text or PDF, CSV, or a .zip of any of them (how most meets send results).
 */
export async function readResultFiles(files: File[]): Promise<ReadResult> {
  const out: ReadResult = { swims: [], notes: [], errors: [] };
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (/\.zip$/i.test(file.name) || (bytes[0] === 0x50 && bytes[1] === 0x4b)) {
      const { readZip } = await import("../race/resultsZip");
      const zip = readZip(bytes);
      if (zip.problem) out.errors.push(`${file.name}: ${ZIP_PROBLEM[zip.problem]}`);
      for (const inner of [...zip.results, ...zip.others]) add(`${file.name} › ${inner.name}`, parseAnyTimes(inner.text, inner.name), out);
      if (!zip.results.length) for (const pdf of zip.pdfs) await addPdf(`${file.name} › ${pdf.name}`, pdf.bytes, out);
    } else if (/\.pdf$/i.test(file.name) || String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-") {
      await addPdf(file.name, bytes, out);
    } else {
      const { decodeResults } = await import("../race/resultsZip");
      add(file.name, parseAnyTimes(decodeResults(bytes), file.name), out);
    }
  }
  return out;
}
