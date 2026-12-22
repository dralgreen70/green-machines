import { encodeShare, shareFromModel } from "../race/share";
import { eventInfo, raceModelFor, type MeetRecap, type RecapSwim, type RecapSwimmer, type RecapTime } from "./recap";

/** One event in one course: the best time and every swim behind it. */
export interface EventProgress {
  key: string;
  /** "100 Yard Freestyle" */
  title: string;
  best: RecapTime;
  /** Oldest first. */
  swims: RecapTime[];
  /** Seconds between the first swim and the best one. */
  improved: number;
  /** Link that races the best swim against the one it beat, if there is one. */
  raceHref: string | null;
}

/** Personal bests by event. Yards and metres are never mixed. */
export function progressFor(swimmer: RecapSwimmer, meets: MeetRecap[]): EventProgress[] {
  const groups = new Map<string, RecapTime[]>();
  // meetsFor already sorts events by stroke, then distance, within a meet.
  for (const { time } of meets.flatMap((m) => m.swims)) {
    const key = `${time.eventName}|${time.course}`;
    groups.set(key, [...(groups.get(key) ?? []), time]);
  }
  const fastest = (times: RecapTime[]) =>
    times.reduce<RecapTime | null>((best, t) => (!best || t.timeInSeconds < best.timeInSeconds ? t : best), null);

  return [...groups.entries()]
    .map(([key, times]) => {
      const swims = [...times].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
      const best = fastest(swims)!;
      const previousBest = fastest(swims.slice(0, swims.indexOf(best)));
      const race: RecapSwim = { time: best, previousBest, drop: null, isBest: true, firstSwim: !previousBest };
      const info = eventInfo(best);
      return {
        key,
        title: info.title,
        best,
        swims,
        improved: Math.round((swims[0]!.timeInSeconds - best.timeInSeconds) * 100) / 100,
        raceHref:
          previousBest && info.distance
            ? `/race?r=${encodeURIComponent(encodeShare(shareFromModel(raceModelFor(swimmer, race))))}`
            : null,
      };
    })
    .sort((a, b) => b.swims.length - a.swims.length || a.title.localeCompare(b.title));
}
