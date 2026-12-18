import { raceModelFor, type RecapSwim, type RecapSwimmer, type RecapTime } from "../recap/recap";
import type { RaceModel, Split } from "../race/types";

/**
 * The homepage demo: a made-up swimmer racing a ghost of her old best.
 * Never a real swimmer: the homepage is public.
 */
export const DEMO_SWIMMER: RecapSwimmer = { id: -1, firstName: "Ava", lastName: "Demo" };

function splits(cumulative: number[]): Split[] {
  return cumulative.map((at, i) => ({
    distance: (i + 1) * 25,
    splitTime: Math.round((at - (cumulative[i - 1] ?? 0)) * 100) / 100,
    cumulativeSplitTime: at,
  }));
}

const OLD_BEST: RecapTime = {
  id: -2,
  eventName: "100 FR SCY",
  timeInSeconds: 68.91,
  date: "2026-10-18T12:00:00.000Z",
  meetName: "Fall Classic",
  course: "SCY",
  splits: splits([15.12, 32.8, 50.71, 68.91]),
};

const NEW_SWIM: RecapTime = {
  id: -3,
  eventName: "100 FR SCY",
  timeInSeconds: 66.47,
  date: "2026-12-06T12:00:00.000Z",
  meetName: "Winter Invitational",
  course: "SCY",
  splits: splits([14.71, 31.62, 48.85, 66.47]),
};

export const DEMO_SWIM: RecapSwim = {
  time: NEW_SWIM,
  previousBest: OLD_BEST,
  drop: Math.round((OLD_BEST.timeInSeconds - NEW_SWIM.timeInSeconds) * 100) / 100,
  isBest: true,
  firstSwim: false,
};

export function demoRaceModel(): RaceModel {
  return raceModelFor(DEMO_SWIMMER, DEMO_SWIM, { enabled: true, text: "LaneReel" });
}
