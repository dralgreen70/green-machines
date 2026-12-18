/**
 * Maps video time to race time for the exported broadcast: a lineup intro,
 * the race at the chosen speed with a slow-motion finish, then results.
 *
 * Highlight mode (used by meet reels) keeps the swimming close to real
 * speed: rather than fast-forwarding a long race, it shows the start, cuts
 * to the last length or two, and plays the finish for real.
 */
export interface TimelinePiece {
  /** Video second this piece starts. */
  videoStart: number;
  raceFrom: number;
  raceTo: number;
  /** Race seconds per video second. */
  rate: number;
}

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
  /** A jump from the start to near the finish, if any. */
  cut: { video: number; from: number; to: number } | null;
  pieces: TimelinePiece[];
  /** Race seconds for a video second (clamped to 0..duration). */
  raceTimeAt(videoSeconds: number): number;
  /** Video second at which the race clock shows `raceSeconds` (a skipped moment maps to the cut). */
  videoTimeAt(raceSeconds: number): number;
}

export const INTRO_SECONDS = 2.8;
export const OUTRO_SECONDS = 4.6;
export const SLOW_RATE = 0.35;
/** Longest race portion of a video, so long events still make a shareable clip. */
export const MAX_RACE_VIDEO_SECONDS = 75;
/** Highlight mode: never play faster than this; cut instead. */
export const HIGHLIGHT_MAX_SPEED = 1.5;
/** Highlight mode: race seconds of the start shown before a cut (dive and breakout). */
export const HIGHLIGHT_OPENING = 4.5;

export interface TimelineOptions {
  intro?: number;
  outro?: number;
  maxRaceSeconds?: number;
  /** Cut instead of fast-forwarding; snaps the cut to these wall times. */
  highlight?: { walls: number[] };
}

export function buildTimeline(
  duration: number,
  firstFinish: number | null,
  requestedSpeed: number,
  options: TimelineOptions = {}
): Timeline {
  const race = Math.max(0.1, duration);
  const maxRace = options.maxRaceSeconds ?? MAX_RACE_VIDEO_SECONDS;
  const intro = options.intro ?? INTRO_SECONDS;
  const outro = options.outro ?? OUTRO_SECONDS;

  let slow: Timeline["slow"] = null;
  if (firstFinish != null && firstFinish > 1.5) {
    const from = Math.max(0, firstFinish - 1.1);
    const to = Math.min(race, firstFinish + 0.45);
    if (to > from) slow = { from, to, rate: SLOW_RATE };
  }
  const slowVideo = slow ? (slow.to - slow.from) / slow.rate : 0;
  const slowRace = slow ? slow.to - slow.from : 0;

  let speed = requestedSpeed > 0 ? requestedSpeed : 1;
  let cut: { from: number; to: number } | null = null;

  if (options.highlight) {
    const playable = Math.max(1, maxRace - slowVideo);
    const needed = (race - slowRace) / playable;
    if (needed <= speed) {
      // Fits at the requested speed.
    } else if (needed <= HIGHLIGHT_MAX_SPEED || !slow) {
      speed = needed;
    } else if (needed <= HIGHLIGHT_MAX_SPEED * 1.3) {
      // A short race (a 50): run a little long rather than cut it.
      speed = HIGHLIGHT_MAX_SPEED;
    } else {
      // Show the start, then jump to the finish approach.
      const after = (race - slow.to) / speed;
      const approach = Math.max(2, playable - HIGHLIGHT_OPENING / speed - after) * speed;
      const target = slow.from - approach;
      const lo = HIGHLIGHT_OPENING + 1;
      const hi = slow.from - 2;
      // Prefer the moment the leader turns at a wall, near the target.
      const snapped = options.highlight.walls
        .filter((w) => w >= lo && w <= hi)
        .reduce<number | null>(
          (best, w) => (best == null || Math.abs(w - target) < Math.abs(best - target) ? w : best),
          null
        );
      const to = snapped != null && Math.abs(snapped - target) < 6 ? snapped - 0.4 : target;
      if (to > lo) cut = { from: HIGHLIGHT_OPENING, to };
      else speed = needed;
    }
  } else if (race / speed > maxRace) {
    speed = race / maxRace;
  }

  // Lay out the race as pieces of constant rate.
  const spans: Array<{ from: number; to: number; rate: number }> = [];
  const push = (from: number, to: number, rate: number) => {
    if (to > from + 1e-9) spans.push({ from, to, rate });
  };
  const play = (from: number, to: number) => {
    if (slow && slow.to > from && slow.from < to) {
      push(from, Math.max(from, slow.from), speed);
      push(Math.max(from, slow.from), Math.min(to, slow.to), slow.rate);
      push(Math.min(to, slow.to), to, speed);
    } else push(from, to, speed);
  };
  if (cut) {
    play(0, cut.from);
    play(cut.to, race);
  } else play(0, race);

  const pieces: TimelinePiece[] = [];
  let at = intro;
  for (const span of spans) {
    pieces.push({ videoStart: at, raceFrom: span.from, raceTo: span.to, rate: span.rate });
    at += (span.to - span.from) / span.rate;
  }
  const raceEndsAt = at;
  const cutPiece = cut ? pieces.find((p) => Math.abs(p.raceFrom - cut.to) < 1e-9) : undefined;

  return {
    intro,
    outro,
    raceEndsAt,
    total: raceEndsAt + outro,
    speed,
    slow,
    cut: cut && cutPiece ? { video: cutPiece.videoStart, from: cut.from, to: cut.to } : null,
    pieces,
    raceTimeAt(video: number) {
      if (video <= intro) return 0;
      for (let i = pieces.length - 1; i >= 0; i -= 1) {
        const p = pieces[i]!;
        if (video >= p.videoStart) return Math.min(p.raceTo, p.raceFrom + (video - p.videoStart) * p.rate);
      }
      return 0;
    },
    videoTimeAt(raceSeconds: number) {
      const r = Math.max(0, Math.min(race, raceSeconds));
      for (const p of pieces) {
        if (r <= p.raceTo) return p.videoStart + Math.max(0, r - p.raceFrom) / p.rate;
      }
      return raceEndsAt;
    },
  };
}
