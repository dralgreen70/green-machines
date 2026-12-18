/**
 * Turn matched swims into inserts, split backfills, and updates.
 *
 * Identity matches `sameSwim` from the upload planner: same event, same time
 * (within 0.005s), and a date within a day. PDF results often only know the
 * meet's start and end, so a time already stored on a day inside that meet
 * is the same swim too. Re-running does not insert a second SwimTime.
 *
 * Prelims and finals of one event share the meet date in a PDF. The final is
 * kept. A later file with a different time in the same event/date/meet slot
 * updates that row (a prelim that was all the meet had posted).
 */

import { sameSwim } from "../../src/lib/uploads/plan";
import type { LscSwim, SwimRound } from "./types";

export interface StoredTime {
  id: number;
  eventName: string;
  timeInSeconds: number;
  /** ISO date or YYYY-MM-DD */
  date: string;
  meetName: string;
  course: string;
  splitCount: number;
}

export interface SwimPlan {
  swim: LscSwim;
  existingId: number | null;
  insert: boolean;
  /** Add splits onto a stored swim that has none. */
  backfillSplits: boolean;
  /** The stored time changed (prelim replaced by a final, or a correction). */
  updateTime: boolean;
  /** Adopt the LSC meet name onto a swim we already had under another name. */
  updateMeet: boolean;
}

const ROUND_RANK: Record<SwimRound, number> = { final: 3, timed: 2, "": 2, prelim: 1 };

export function collapseRounds(swims: LscSwim[]): LscSwim[] {
  const byKey = new Map<string, LscSwim>();
  for (const swim of swims) {
    const key = [
      swim.swimmer.id,
      swim.swimmer.firstName.toLowerCase(),
      swim.swimmer.lastName.toLowerCase(),
      swim.eventName,
      swim.meetName,
      swim.date,
    ].join("|");
    const current = byKey.get(key);
    if (!current || prefer(swim, current)) byKey.set(key, swim);
  }
  return [...byKey.values()];
}

function prefer(next: LscSwim, current: LscSwim): boolean {
  const rank = ROUND_RANK[next.round] - ROUND_RANK[current.round];
  if (rank !== 0) return rank > 0;
  if (next.splits.length !== current.splits.length) return next.splits.length > current.splits.length;
  return next.timeInSeconds < current.timeInSeconds;
}

function dayNumber(date: string): number {
  const parsed = Date.parse(date.slice(0, 10));
  return Number.isNaN(parsed) ? Number.NaN : Math.round(parsed / 86_400_000);
}

function sameSlot(stored: StoredTime, swim: LscSwim): boolean {
  return (
    stored.eventName === swim.eventName &&
    stored.meetName === swim.meetName &&
    dayNumber(stored.date) === dayNumber(swim.date)
  );
}

/**
 * Same performance, even when a PDF dated the swim on the meet's first day
 * and an earlier upload used the real session day.
 */
export function sameTimeSwim(stored: StoredTime, swim: LscSwim): boolean {
  if (stored.eventName !== swim.eventName) return false;
  if (Math.abs(stored.timeInSeconds - swim.timeInSeconds) >= 0.005) return false;
  if (sameSwim(stored, swim)) return true;
  if (!swim.meetEnd) return false;
  const day = dayNumber(stored.date);
  const start = dayNumber(swim.date);
  const end = dayNumber(swim.meetEnd);
  if ([day, start, end].some((value) => Number.isNaN(value))) return false;
  return day >= Math.min(start, end) - 1 && day <= Math.max(start, end) + 1;
}

export function planSwims(swims: LscSwim[], existing: StoredTime[]): SwimPlan[] {
  const collapsed = collapseRounds(swims);
  const seen: LscSwim[] = [];
  const plans: SwimPlan[] = [];
  for (const swim of collapsed) {
    if (seen.some((other) => sameSwim(other, swim))) continue;
    seen.push(swim);
    const same = existing.find((stored) => sameTimeSwim(stored, swim));
    if (same) {
      const updateMeet = same.meetName !== swim.meetName;
      const backfillSplits = same.splitCount === 0 && swim.splits.length > 0;
      plans.push({
        swim,
        existingId: same.id,
        insert: false,
        backfillSplits,
        updateTime: false,
        updateMeet,
      });
      continue;
    }
    const slot = existing.find((stored) => sameSlot(stored, swim));
    if (slot) {
      plans.push({
        swim,
        existingId: slot.id,
        insert: false,
        backfillSplits: false,
        updateTime: Math.abs(slot.timeInSeconds - swim.timeInSeconds) >= 0.005,
        updateMeet: false,
      });
      continue;
    }
    plans.push({ swim, existingId: null, insert: true, backfillSplits: false, updateTime: false, updateMeet: false });
  }
  return plans;
}

export function noonUtc(day: string): Date {
  return new Date(`${day.slice(0, 10)}T12:00:00.000Z`);
}
