/** Pool dimensions shared by the cameras and the 3D venue (metres). */
export const LANES = 10;
export const LANE_W = 2.5;
export const POOL_W = LANES * LANE_W;
/** Extra water outside lanes 1 and 10. */
export const EDGE = 0.45;
export const DEPTH = 2.2;

export const laneCenter = (laneIndex: number) => (laneIndex + 0.5) * LANE_W;
