import { nameScore } from "../uploads/plan";

/**
 * A parent asking to join a swimmer who already has a parent here. (A swimmer
 * with no parent yet is connected right away, with no request.)
 *
 * Requests wait in the SwimmerRequest table until one of the swimmer's parents,
 * or an admin if there's a dispute, answers them. The
 * status column says who is asking for whom ("claim:userId:swimmerId"), so no
 * new table is needed, and the weekly sync skips them (it reads "pending").
 */
export const CLAIM_PREFIX = "claim:";
/** Open requests one parent can have at a time. */
export const MAX_CLAIMS = 6;
/** Existing swimmers one account can take without a code, so nobody collects the whole roster. */
export const MAX_FAMILY = 8;

export function claimStatus(userId: number, swimmerId: number): string {
  return `${CLAIM_PREFIX}${userId}:${swimmerId}`;
}

export function parseClaim(status: string): { userId: number; swimmerId: number } | null {
  const match = /^claim:(\d{1,9}):(\d{1,9})$/.exec(status);
  return match ? { userId: Number(match[1]), swimmerId: Number(match[2]) } : null;
}

/**
 * Swimmers a parent may mean by the full name they typed: the same last name,
 * and the same first name or a short form of it. Exact names come first.
 */
export function matchTypedName<T extends { firstName: string; lastName: string }>(
  typed: { firstName: string; lastName: string },
  swimmers: T[]
): T[] {
  return swimmers
    .map((swimmer) => ({ swimmer, score: nameScore(swimmer, typed) }))
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((m) => m.swimmer);
}
