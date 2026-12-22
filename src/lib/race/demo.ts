import { LANE_COLORS, NUM_LANES, emptyLane } from "./lanes";
import { pastSelfHeat, pickProgression, type Heat, type PastSwim } from "./progression";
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
3,Skye Marsh,100 Free,SCY,freestyle,57.90,27.80;30.10,New Year Meet,2026-01-18
4,Nora Vale,100 Free,SCY,freestyle,58.42,28.10;30.32,New Year Meet,2026-01-18
5,Riley Cole,100 Free,SCY,freestyle,1:02.15,29.80;32.35,New Year Meet,2026-01-18
`;

export const SAMPLE_MEET = `Winter Invite
Event 5  Girls 100 Yard Freestyle
================================================================
    Name                    Age Team                 Finals Time
================================================================
  1 Marsh, Skye                14 RACE                   57.90
      27.80    30.10
  2 Vale, Nora                13 RACE                   58.42
      28.10    30.32
  3 Cole, Riley               11 RACE                 1:02.15
      29.80    32.35
 -- Reyes, Tess                 12 RACE                    NS
`;

/* ---- One made-up race for each thing only LaneReel can show ---- */

export type DemoMode = "past-self" | "together" | "next-cut";

export function isDemoMode(value: string | null): value is DemoMode {
  return value === "past-self" || value === "together" || value === "next-cut";
}

export interface DemoRace extends Heat {
  ghosts: GhostSpec[];
  /** For the next-cut demo: the table, so the studio finds the cut itself. */
  cut?: { table: "girls" | "boys"; ageGroup: "13-14" };
}

function demoLane(index: number, firstName: string, lastName: string, walls: [number, number, number, number], meetName: string, date: string): LaneEntry {
  const splits = splitsFromCumulative(walls, 25);
  return {
    ...emptyLane(index, "SCY"),
    color: LANE_COLORS[index]!,
    query: `${firstName} ${lastName[0]}.`,
    firstName,
    lastName,
    eventName: "100 Freestyle SCY",
    timeInSeconds: walls[3],
    lengths: 4,
    splits,
    splitsText: splits.map((split) => split.splitTime.toFixed(2)).join(", "),
    meetName,
    date,
  };
}

const heatOf = (heatName: string, focus: number, filled: LaneEntry[], first: number): Heat => {
  const lanes = Array.from({ length: NUM_LANES }, (_, index) => emptyLane(index));
  filled.forEach((lane, i) => (lanes[first + i] = lane));
  return { heatName, course: "SCY", lanes, focus };
};

export function createModeDemo(mode: DemoMode): DemoRace {
  if (mode === "past-self") {
    const swims: PastSwim[] = (
      [
        ["2024-10-12", "Fall Open", [15.9, 33.6, 51.9, 69.8]],
        ["2025-03-08", "Spring Champs", [15.1, 31.7, 48.9, 65.7]],
        ["2025-11-15", "Turkey Splash", [14.5, 30.3, 46.6, 62.4]],
        ["2026-12-12", "Winter Finals", [13.7, 28.6, 43.9, 58.9]],
      ] as Array<[string, string, [number, number, number, number]]>
    ).map(([date, meetName, walls], i) => ({
      id: `demo-${i}`, date, meetName, eventName: "100 Freestyle SCY", course: "SCY", timeInSeconds: walls[3], splits: splitsFromCumulative(walls, 25),
    }));
    const swimmer = { swimmerId: null, firstName: "Tess", lastName: "Reyes", displayName: "Tess R.", isMinor: true, visibility: "private" as const };
    return { ...pastSelfHeat(swimmer, pickProgression(swims))!, ghosts: [] };
  }
  if (mode === "together") {
    return {
      ...heatOf(
        "Three meets, one race: 100 Free",
        4,
        [
          demoLane(3, "Nora", "Vale", [13.6, 28.5, 43.6, 58.35], "Columbus, Ohio", "2026-11-21"),
          demoLane(4, "Tess", "Reyes", [13.7, 28.6, 43.4, 57.9], "Austin, Texas", "2026-12-12"),
          demoLane(5, "Riley", "Reyes", [13.4, 28.2, 43.5, 58.8], "Austin, Texas", "2026-12-12"),
          demoLane(6, "Quinn", "Hart", [13.3, 28.1, 43.2, 58.1], "Portland, Oregon", "2026-12-05"),
        ],
        3
      ),
      ghosts: [],
    };
  }
  return {
    ...heatOf("Quinn H.: 100 Yard Freestyle", 4, [demoLane(4, "Quinn", "Hart", [14.2, 29.7, 45.6, 61.31], "Winter Finals", "2026-12-12")], 4),
    ghosts: [],
    cut: { table: "girls", ageGroup: "13-14" },
  };
}
