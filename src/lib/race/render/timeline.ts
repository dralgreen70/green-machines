/**
 * Maps video time to race time for the exported broadcast: a lineup intro,
 * the race at the chosen speed with a slow-motion finish, then results.
 */
export interface Timeline {
  /** Video seconds before the start signal. */
  intro: number;
  /** Video seconds the results card is held after the last finish. */
  outro: number;
  /** Video second the race clock reaches its end. */
  raceEndsAt: number;
  total: number;
  /** Playback rate actually used outside the slow-motion window. */
  speed: number;
  /** Race-time window shown in slow motion, if any. */
  slow: { from: number; to: number; rate: number } | null;
  /** Race seconds for a video second (clamped to 0..duration). */
  raceTimeAt(videoSeconds: number): number;
  /** Video second at which the race clock shows `raceSeconds`. */
  videoTimeAt(raceSeconds: number): number;
}

export const INTRO_SECONDS = 2.8;
export const OUTRO_SECONDS = 4.6;
export const SLOW_RATE = 0.35;
/** Longest race portion of a video, so long events still make a shareable clip. */
export const MAX_RACE_VIDEO_SECONDS = 75;

export function buildTimeline(
  duration: number,
  firstFinish: number | null,
  requestedSpeed: number,
  options: { intro?: number; outro?: number; maxRaceSeconds?: number } = {}
): Timeline {
  const race = Math.max(0.1, duration);
  const maxRace = options.maxRaceSeconds ?? MAX_RACE_VIDEO_SECONDS;
  let speed = requestedSpeed > 0 ? requestedSpeed : 1;
  if (race / speed > maxRace) speed = race / maxRace;

  let slow: Timeline["slow"] = null;
  if (firstFinish != null && firstFinish > 1.5) {
    const from = Math.max(0, firstFinish - 1.1);
    const to = Math.min(race, firstFinish + 0.45);
    if (to > from) slow = { from, to, rate: SLOW_RATE };
  }

  const a = slow ? slow.from / speed : race / speed;
  const b = slow ? (slow.to - slow.from) / slow.rate : 0;
  const c = slow ? (race - slow.to) / speed : 0;
  const raceVideo = a + b + c;
  const intro = options.intro ?? INTRO_SECONDS;
  const outro = options.outro ?? OUTRO_SECONDS;
  const raceEndsAt = intro + raceVideo;

  return {
    intro,
    outro,
    raceEndsAt,
    total: raceEndsAt + outro,
    speed,
    slow,
    raceTimeAt(video: number) {
      const v = video - intro;
      if (v <= 0) return 0;
      if (!slow) return Math.min(race, v * speed);
      if (v <= a) return v * speed;
      if (v <= a + b) return slow.from + (v - a) * slow.rate;
      return Math.min(race, slow.to + (v - a - b) * speed);
    },
    videoTimeAt(raceSeconds: number) {
      const r = Math.max(0, Math.min(race, raceSeconds));
      if (!slow || r <= slow.from) return intro + r / speed;
      if (r <= slow.to) return intro + a + (r - slow.from) / slow.rate;
      return intro + a + b + (r - slow.to) / speed;
    },
  };
}
