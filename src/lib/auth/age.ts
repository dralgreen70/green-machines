/** Accounts are for people 13 and up; a parent holds the account for younger swimmers. */
export const MIN_AGE = 13;

export const UNDER_AGE_MESSAGE =
  "You can't make your own account yet. Ask a parent to make one, and you can use LaneReel together.";

/**
 * Is someone born in this month at least 13? Null when the date makes no
 * sense. Without the day, the birthday month itself still counts as 12.
 */
export function oldEnough(month: unknown, year: unknown, now = new Date()): boolean | null {
  const m = Number(month);
  const y = Number(year);
  if (!Number.isInteger(m) || m < 1 || m > 12 || !Number.isInteger(y)) return null;
  const months = (now.getUTCFullYear() - y) * 12 + (now.getUTCMonth() + 1 - m);
  if (months < 0 || months > 120 * 12) return null;
  return months > MIN_AGE * 12;
}
