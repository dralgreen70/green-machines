import { LANE_COLORS, NUM_LANES, emptyLane } from "./lanes";
import { splitsFromCumulative } from "./timing";
import type { Course, GhostSpec, LaneEntry } from "./types";

/**
 * The race everyone sees first: six made-up swimmers, never real kids. The
 * field spreads out so every move shows. A new swimmer powers out of each turn
 * to take the lead: Quinn, then Nora, then Skye. Tess holds an even pace, comes
 * from behind on the last length, and breaks the pool record by 0.10.
 */
const FIELD: Array<{ lane: number; firstName: string; lastName: string; walls: [number, number, number, number] }> = [
  { lane: 2, firstName: "Brooke", lastName: "Park", walls: [11.9, 24.6, 37.6, 50.95] },
  { lane: 3, firstName: "Riley", lastName: "Cole", walls: [11.5, 24.2, 37.2, 50.4] },
  { lane: 4, firstName: "Quinn", lastName: "Hart", walls: [11.0, 23.9, 37.0, 50.1] },
  { lane: 5, firstName: "Nora", lastName: "Vale", walls: [11.2, 23.3, 36.65, 49.6] },
  { lane: 6, firstName: "Skye", lastName: "Marsh", walls: [11.7, 23.55, 36.05, 49.14] },
  { lane: 7, firstName: "Tess", lastName: "Reyes", walls: [12.0, 24.3, 36.6, 48.9] },
];
const RECORD = [11.3, 23.7, 36.35, 49.0];
/** The winner's lane, counting from zero. */
export const DEMO_STAR = 6;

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
                id: "star-prelims",
                date: "2026-12-11",
                meetName: "Prelims",
                timeInSeconds: 49.94,
                splits: splitsFromCumulative([12.1, 24.6, 37.2, 49.94], 25),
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
        label: "Pool Record 49.00",
        timeInSeconds: 49,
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
 -- Gale, Tess                 12 RACE                    NS
`;
