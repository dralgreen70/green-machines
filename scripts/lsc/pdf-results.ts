/**
 * Find roster swimmers in a North Texas results PDF. Reading the PDF itself is
 * shared with the upload page: see src/lib/race/meetPdf.ts.
 */

import { parseResultLines, pdfLines, splitsFor } from "../../src/lib/race/meetPdf";
import { canonicalEventName } from "../../src/lib/uploads/plan";
import { matchSwimmer, withHints } from "./matcher";
import type { CourseCode, LscSwim, TrackedSwimmer } from "./types";

export * from "../../src/lib/race/meetPdf";

export interface PdfMeet {
  name: string;
  /** YYYY-MM-DD */
  start: string;
  /** YYYY-MM-DD */
  end: string;
  course: CourseCode;
  source: string;
}

function believable(time: number, distance: number): boolean {
  return time > distance * 0.2 && time < 3600;
}

export function swimsFromResultLines(lines: string[], meet: PdfMeet, roster: TrackedSwimmer[]): LscSwim[] {
  const hinted = roster.map(withHints);
  const swims: LscSwim[] = [];
  for (const draft of parseResultLines(lines, meet.course)) {
    if (!believable(draft.time, draft.event.distance)) continue;
    const swimmer = matchSwimmer(hinted, { firstName: draft.firstName, lastName: draft.lastName, team: draft.team });
    if (!swimmer) continue;
    const course = (draft.event.course || meet.course) as CourseCode;
    swims.push({
      swimmer,
      eventName: canonicalEventName(draft.event.distance, draft.event.stroke, course),
      timeInSeconds: Math.round(draft.time * 100) / 100,
      date: meet.start,
      meetEnd: meet.end,
      meetName: meet.name,
      course,
      splits: splitsFor(draft),
      round: draft.round,
      team: draft.team,
      age: draft.age,
      source: meet.source,
    });
  }
  return swims;
}

/** Pull positioned text out of a PDF and parse roster swims. */
export async function swimsFromPdf(bytes: Uint8Array, meet: PdfMeet, roster: TrackedSwimmer[]): Promise<LscSwim[]> {
  return swimsFromResultLines(await pdfLines(bytes), meet, roster);
}
