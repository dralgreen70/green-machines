import { safeDisplayName } from "../race/privacy";
import { newVersusOld } from "../race/progression";
import { encodeShare, shareFromModel } from "../race/share";
import { cutCallout, nextCut, type AgeGroup, type CutTable } from "../standards";
import { eventInfo, type RecapSwim } from "../recap/recap";
import type { PbLine } from "./message";

/**
 * A new best as a line in the email. The race link carries the first name and
 * last initial only, and opens without an account.
 */
export function pbLine(
  swimmer: { firstName: string; lastName: string },
  swim: RecapSwim,
  origin: string,
  group: { table: CutTable; ageGroup: AgeGroup } | null
): PbLine | null {
  const { time, previousBest } = swim;
  if (!previousBest) return null;
  const info = eventInfo(time);
  const displayName = safeDisplayName(swimmer.firstName, swimmer.lastName);
  const heat = newVersusOld(
    { swimmerId: null, firstName: swimmer.firstName, lastName: swimmer.lastName.trim().slice(0, 1), displayName, isMinor: true, visibility: "private" },
    time,
    previousBest
  );
  const setup = shareFromModel({ ...heat, ghosts: [], revealFullNames: false, watermark: { enabled: true, text: "LaneReel" } });
  const cut =
    group && info.distance
      ? nextCut({ ...group, course: info.course, distance: info.distance, stroke: info.stroke }, time.timeInSeconds)
      : null;
  return {
    swimmer: displayName,
    event: info.title,
    oldTime: previousBest.timeInSeconds,
    newTime: time.timeInSeconds,
    meet: time.meetName,
    cut: cut ? cutCallout(cut) : null,
    raceUrl: `${origin}/race?r=${encodeShare(setup)}`,
  };
}
