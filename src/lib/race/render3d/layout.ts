/** Pool dimensions shared by the cameras and the 3D venue (metres). */
export const LANES = 10;
export const LANE_W = 2.5;
export const POOL_W = LANES * LANE_W;
/** Extra water outside lanes 1 and 10. */
export const EDGE = 0.45;
export const DEPTH = 2.2;

/**
 * Skin tones by lane, so a heat looks like a real mix of people. They come
 * from the lane number alone, never from anything about the swimmer.
 */
const SKIN_TONES = ["#e2b697", "#8d5b3e", "#d3a084", "#5f3c2a", "#c08a64", "#ecc4aa", "#a56e4b", "#744a34", "#daa680", "#b37b58"];
export const skinTone = (laneIndex: number) => SKIN_TONES[((laneIndex % SKIN_TONES.length) + SKIN_TONES.length) % SKIN_TONES.length]!;

export const laneCenter = (laneIndex: number) => (laneIndex + 0.5) * LANE_W;
