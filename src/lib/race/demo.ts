import { LANE_COLORS, NUM_LANES, emptyLane } from "./lanes";
import { splitsFromCumulative } from "./timing";
import type { Course, GhostSpec, LaneEntry } from "./types";

/**
 * The race everyone sees first: six made-up swimmers, never real kids. Times
 * at each wall are set so the lead changes twice on every length after the
 * first: Quinn, Riley, Nora, Quinn again, Skye, Nora again, and then Ava, who
 * wins by 0.03 in the last few yards and breaks the pool record by 0.02.
 */
const FIELD: Array<{ lane: number; firstName: string; lastName: string; walls: [number, number, number, number] }> = [
  { lane: 2, firstName: "Riley", lastName: "Cole", walls: [11.08, 23.58, 36.58, 49.47] },
  { lane: 3, firstName: "Skye", lastName: "Marsh", walls: [11.4, 24.05, 36.33, 49.22] },
  { lane: 4, firstName: "Quinn", lastName: "Hart", walls: [11.02, 23.64, 36.4, 49.31] },
  { lane: 5, firstName: "Nora", lastName: "Vale", walls: [11.3, 23.5, 36.47, 49.11] },
  { lane: 6, firstName: "Ava", lastName: "Reyes", walls: [11.35, 23.9, 36.6, 49.08] },
  { lane: 7, firstName: "June", lastName: "Park", walls: [11.28, 23.8, 36.62, 49.39] },
];
const RECORD = [11.4, 23.85, 36.55, 49.1];
/** Ava's lane, counting from zero. */
export const DEMO_STAR = 5;

export function createDemoHeat(): {
  heatName: string;
  course: Course;
  lanes: LaneEntry[];
  ghosts: GhostSpec[];
} {
  const lanes = Array.from({ length: NUM_LANES }, (_, index) => emptyLane(index));
  for (const swimmer of FIELD) {
    const index = swimmer.lane - 1;
    const splits = splitsFromCumulative(swimmer.walls, 25);
    lanes[index] = {
      ...emptyLane(index, "SCY"),
      color: LANE_COLORS[index]!,
      query: `${swimmer.firstName} ${swimmer.lastName[0]}.`,
      firstName: swimmer.firstName,
      lastName: swimmer.lastName,
      isMinor: true,
      visibility: "private",
      eventName: "100 Freestyle SCY",
      course: "SCY",
      stroke: "freestyle",
      timeInSeconds: swimmer.walls[3],
      lengths: 4,
      splits,
      splitsText: splits.map((split) => split.splitTime.toFixed(2)).join(", "),
      meetName: "Winter Finals",
      date: "2026-12-12",
      history:
        index === DEMO_STAR
          ? [
              {
                id: "ava-prelims",
                date: "2026-12-11",
                meetName: "Prelims",
                timeInSeconds: 49.94,
                splits: splitsFromCumulative([11.52, 24.2, 37.05, 49.94], 25),
                eventName: "100 Freestyle SCY",
                course: "SCY",
                stroke: "freestyle",
              },
            ]
          : [],
    };
  }
  return {
    heatName: "100 Yard Freestyle Final",
    course: "SCY",
    lanes,
    ghosts: [
      {
        id: "pool-record",
        mode: "cut",
        label: "Pool Record 49.10",
        timeInSeconds: 49.1,
        splits: splitsFromCumulative(RECORD, 25),
        lengths: 4,
        stroke: "freestyle",
        course: "SCY",
        laneIndex: null,
        color: "#fbbf24",
      },
    ],
  };
}

export const SAMPLE_CSV = `lane,name,event,course,stroke,time,splits,meet,date
3,Sydney Gale,100 Free,SCY,freestyle,57.90,27.80;30.10,New Year Meet,2026-01-18
4,Mady Gale,100 Free,SCY,freestyle,58.42,28.10;30.32,New Year Meet,2026-01-18
5,Lilly Gale,100 Free,SCY,freestyle,1:02.15,29.80;32.35,New Year Meet,2026-01-18
`;

export const SAMPLE_MEET = `Winter Invite
Event 5  Girls 100 Yard Freestyle
================================================================
    Name                    Age Team                 Finals Time
================================================================
  1 Gale, Sydney              14 RACE                   57.90
      27.80    30.10
  2 Gale, Mady                13 RACE                   58.42
      28.10    30.32
  3 Gale, Lilly               11 RACE                 1:02.15
      29.80    32.35
 -- Gale, Ava                  12 RACE                    NS
`;
