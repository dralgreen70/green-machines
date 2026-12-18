import { LANE_COLORS, NUM_LANES, emptyLane } from "./lanes";
import type { Course, GhostSpec, LaneEntry, Split } from "./types";

function pair(first: number, second: number): Split[] {
  const cumulative = Math.round((first + second) * 100) / 100;
  return [
    { distance: 50, splitTime: first, cumulativeSplitTime: first },
    { distance: 100, splitTime: second, cumulativeSplitTime: cumulative },
  ];
}

function lane(
  index: number,
  input: {
    firstName: string;
    lastName: string;
    time: number;
    splits: Split[];
    meetName: string;
    date: string;
    history?: LaneEntry["history"];
  }
): LaneEntry {
  return {
    ...emptyLane(index, "SCY"),
    color: LANE_COLORS[index]!,
    query: `${input.firstName} ${input.lastName[0]}.`,
    firstName: input.firstName,
    lastName: input.lastName,
    isMinor: true,
    visibility: "private",
    eventName: "100 Freestyle SCY",
    course: "SCY",
    stroke: "freestyle",
    timeInSeconds: input.time,
    lengths: 4,
    splits: input.splits,
    splitsText: input.splits.map((split) => split.splitTime.toFixed(2)).join(", "),
    meetName: input.meetName,
    date: input.date,
    history: input.history ?? [],
  };
}

export function createDemoHeat(): {
  heatName: string;
  course: Course;
  lanes: LaneEntry[];
  ghosts: GhostSpec[];
} {
  const lanes = Array.from({ length: NUM_LANES }, (_, index) => emptyLane(index));
  lanes[2] = lane(2, {
    firstName: "Sydney",
    lastName: "Green",
    time: 57.9,
    splits: pair(27.8, 30.1),
    meetName: "New Year Meet",
    date: "2026-01-18",
  });
  lanes[3] = lane(3, {
    firstName: "Mady",
    lastName: "Green",
    time: 58.42,
    splits: pair(28.1, 30.32),
    meetName: "New Year Meet",
    date: "2026-01-18",
    history: [
      {
        id: "mady-2025",
        date: "2025-11-09",
        meetName: "November Invitational",
        timeInSeconds: 65.45,
        splits: pair(31.2, 34.25),
        eventName: "100 Freestyle SCY",
        course: "SCY",
        stroke: "freestyle",
      },
    ],
  });
  lanes[4] = lane(4, {
    firstName: "Lilly",
    lastName: "Green",
    time: 62.15,
    splits: pair(29.8, 32.35),
    meetName: "New Year Meet",
    date: "2026-01-18",
  });
  const ghosts: GhostSpec[] = [
    {
      id: "past-mady",
      mode: "past-self",
      label: "Mady · 2025",
      timeInSeconds: 65.45,
      splits: pair(31.2, 34.25),
      lengths: 4,
      stroke: "freestyle",
      course: "SCY",
      laneIndex: 3,
      color: "#e2e8f0",
      meetName: "November Invitational",
      date: "2025-11-09",
    },
    {
      id: "other-riley",
      mode: "swimmer",
      label: "Riley C. · 2024",
      timeInSeconds: 59.8,
      splits: pair(28.9, 30.9),
      lengths: 4,
      stroke: "freestyle",
      course: "SCY",
      laneIndex: 5,
      color: "#fde68a",
      meetName: "City Finals",
      date: "2024-12-07",
    },
    {
      id: "cut-aa",
      mode: "cut",
      label: "AA Cut 55.00",
      timeInSeconds: 55,
      splits: [],
      lengths: 4,
      stroke: "freestyle",
      course: "SCY",
      laneIndex: null,
      color: "#fbbf24",
    },
  ];
  return {
    heatName: "100 Yard Freestyle",
    course: "SCY",
    lanes,
    ghosts,
  };
}

export const SAMPLE_CSV = `lane,name,event,course,stroke,time,splits,meet,date
3,Sydney Green,100 Free,SCY,freestyle,57.90,27.80;30.10,New Year Meet,2026-01-18
4,Mady Green,100 Free,SCY,freestyle,58.42,28.10;30.32,New Year Meet,2026-01-18
5,Lilly Green,100 Free,SCY,freestyle,1:02.15,29.80;32.35,New Year Meet,2026-01-18
`;

export const SAMPLE_MEET = `Winter Invite
Event 5  Girls 100 Yard Freestyle
================================================================
    Name                    Age Team                 Finals Time
================================================================
  1 Green, Sydney             14 RACE                   57.90
      27.80    30.10
  2 Green, Mady               13 RACE                   58.42
      28.10    30.32
  3 Green, Lilly              11 RACE                 1:02.15
      29.80    32.35
 -- Green, Ava                 12 RACE                    NS
`;
