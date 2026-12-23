import { slugify, type MeetRecap } from "./recap";

export interface MeetEntry<S> {
  swimmer: S;
  meet: MeetRecap;
}

export interface SharedMeet<S> {
  slug: string;
  meetName: string;
  startDate: string;
  endDate: string;
  entries: MeetEntry<S>[];
}

/** One meet can span several days, and each swimmer may swim only some of them. */
const SAME_MEET_DAYS = 4;
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/** Meets two or more of these swimmers were at, newest first. */
export function sharedMeets<S extends { id: number }>(swimmers: Array<{ swimmer: S; meets: MeetRecap[] }>): SharedMeet<S>[] {
  const groups: SharedMeet<S>[] = [];
  const all = swimmers
    .flatMap(({ swimmer, meets }) => meets.map((meet) => ({ swimmer, meet })))
    .sort((a, b) => a.meet.startDate.localeCompare(b.meet.startDate));
  for (const entry of all) {
    const name = slugify(entry.meet.meetName);
    const group = groups.find(
      (g) =>
        slugify(g.meetName) === name &&
        days(g.startDate, entry.meet.startDate) <= SAME_MEET_DAYS &&
        !g.entries.some((e) => e.swimmer.id === entry.swimmer.id)
    );
    if (group) {
      group.entries.push(entry);
      if (entry.meet.endDate > group.endDate) group.endDate = entry.meet.endDate;
    } else {
      groups.push({
        slug: `${entry.meet.startDate}-${name}`,
        meetName: entry.meet.meetName,
        startDate: entry.meet.startDate,
        endDate: entry.meet.endDate,
        entries: [entry],
      });
    }
  }
  return groups.filter((g) => g.entries.length > 1).sort((a, b) => b.startDate.localeCompare(a.startDate));
}
