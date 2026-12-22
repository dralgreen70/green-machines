import { formatTime } from "@/lib/utils";
import type { Projection } from "../project";
import { formatGap } from "../timing";
import type { RaceModel } from "../types";

/** What the scoreboard in the hall shows at one instant. Names are the ones already on screen. */
export interface HallBoard {
  title: string;
  clock: string;
  rows: Array<{ place: string; lane: string; name: string; mark: string; done: boolean }>;
}

export const BOARD_ROWS = 6;

export function hallBoard(model: RaceModel, projection: Projection, raceTime: number): HallBoard {
  const running = raceTime > 0;
  const { standings } = projection;
  // Lane order until the start, then race order, like a real timing board.
  const order = running ? standings : [...standings].sort((a, b) => a.laneIndex - b.laneIndex);
  const over = standings.length > 0 && standings.every((row) => row.finished);
  const best = standings.find((row) => row.finished);
  return {
    title: (model.heatName || "Swim").toUpperCase(),
    // Stops on the winner's time once everyone is in.
    clock: over && best ? formatTime(best.timeInSeconds) : formatTime(Math.floor(Math.max(0, raceTime) * 10) / 10).replace(/(\.\d)\d$/, "$1"),
    rows: order.slice(0, BOARD_ROWS).map((row) => ({
      place: running && standings.length > 1 ? String(row.place) : "",
      lane: String(row.lane),
      name: row.name.toUpperCase(),
      mark: row.finished ? formatTime(row.timeInSeconds) : running && standings.length > 1 && row.place > 1 ? formatGap(row.gapSeconds, row.place) : "",
      done: row.finished,
    })),
  };
}
