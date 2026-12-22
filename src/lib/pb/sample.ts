import type { RecapSwim, RecapTime } from "../recap/recap";
import { splitsFromCumulative } from "../race/timing";
import { pbLine } from "./line";
import type { PbLine } from "./message";

/** Made-up bests for the admin's preview and test email. */
export function sampleLines(origin: string, many = false): PbLine[] {
  const time = (id: number, eventName: string, date: string, meetName: string, walls: number[]): RecapTime => ({
    id, eventName, course: "SCY", date: `${date}T12:00:00.000Z`, meetName, timeInSeconds: walls[walls.length - 1]!, splits: splitsFromCumulative(walls, 25),
  });
  const pb = (fresh: RecapTime, old: RecapTime): RecapSwim => ({
    time: fresh, previousBest: old, drop: Math.round((old.timeInSeconds - fresh.timeInSeconds) * 100) / 100, isBest: true, firstSwim: false,
  });
  const free = pb(
    time(2, "100 FR SCY", "2026-12-12", "Winter Finals", [14.2, 29.7, 45.6, 61.31]),
    time(1, "100 FR SCY", "2025-11-15", "Turkey Splash", [15.0, 31.5, 48.4, 64.9])
  );
  const back = pb(time(4, "50 BK SCY", "2026-12-12", "Winter Finals", [17.4, 36.2]), time(3, "50 BK SCY", "2025-11-15", "Turkey Splash", [18.2, 38]));
  const quinn = { firstName: "Quinn", lastName: "Hart" };
  const group = { table: "girls", ageGroup: "13-14" } as const;
  return [
    pbLine(quinn, free, origin, group),
    ...(many ? [pbLine(quinn, back, origin, group), pbLine({ firstName: "Riley", lastName: "Reyes" }, back, origin, null)] : []),
  ].filter((l): l is PbLine => l != null);
}
