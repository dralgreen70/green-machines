import { createDemoHeat } from "../race/demo";
import type { RaceModel } from "../race/types";

/** The homepage race: the same made-up final the Race Studio opens with. Never real swimmers. */
export function demoRaceModel(): RaceModel {
  return { ...createDemoHeat(), revealFullNames: false, watermark: { enabled: true, text: "LaneReel" } };
}
