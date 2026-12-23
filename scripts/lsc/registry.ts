import { collectNorthTexas } from "./ntswim";
import { collectPacific } from "./pacswim";
import { metropolitan, ohio } from "./regions/gomotion";
import { northCarolina } from "./regions/north-carolina";
import { potomacValley } from "./regions/potomac-valley";
import { southernCalifornia } from "./regions/southern-california";
import type { Region } from "./types";

/** Every region the sync checks. Add its label to src/lib/sync/status.ts too. */
export const REGIONS: Region[] = [
  { id: "pacific", lscCode: "PC", label: "Pacific Swimming", collect: collectPacific },
  { id: "north-texas", lscCode: "NT", label: "North Texas Swimming", collect: collectNorthTexas },
  southernCalifornia,
  potomacValley,
  northCarolina,
  ohio,
  metropolitan,
];

/** By id or LSC code: "ohio", "OH". */
export function findRegion(text: string): Region | undefined {
  const wanted = text.trim().toLowerCase();
  return REGIONS.find((r) => r.id === wanted || r.lscCode.toLowerCase() === wanted);
}
