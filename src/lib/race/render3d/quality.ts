/** Standard draws straight to the screen; Cinematic adds glow on highlights and smoother edges. */
export type Quality = "standard" | "cinematic";

export interface DeviceHints {
  /** The main pointer is a finger. */
  touch: boolean;
  /** Processor threads, if the browser says. */
  cores?: number;
  /** Gigabytes of memory, if the browser says. */
  memory?: number;
}

/** Phones, tablets and small computers start on Standard. */
export function defaultQuality({ touch, cores, memory }: DeviceHints): Quality {
  return touch || (cores ?? 8) < 6 || (memory ?? 8) < 8 ? "standard" : "cinematic";
}

/**
 * Quality for one frame. Exports on touch devices always use Standard: a
 * 1080×1920 Cinematic frame needs more graphics memory than phones can spare.
 */
export function frameQuality(chosen: Quality, live: boolean, touch: boolean): Quality {
  return !live && touch ? "standard" : chosen;
}
