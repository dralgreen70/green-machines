import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { cutGroup, cutProfiles } from "@/lib/auth/cuts";
import { HIDDEN } from "@/lib/auth/profiles";
import { isMissingTable } from "@/lib/auth/viewer";
import { emailConfigured, send } from "@/lib/email/send";
import { meetsFor } from "@/lib/recap/recap";
import { pbLine } from "./line";
import { pbMessage, type PbLine } from "./message";
import { unsubscribeToken } from "./unsubscribe";

/** News that has waited this long isn't sent, so switching emails on doesn't release a flood. */
export const STALE_DAYS = 14;
const MAX_ATTEMPTS = 3;
/** Resend's free plan allows 100 a day; leave room for password resets. */
const MAX_PER_RUN = 80;
const TIME_LIMIT_MS = 45_000;
/** Resend accepts two requests a second. */
const PAUSE_MS = 550;

/** Live sending is a separate switch from email itself, off until it's set to "on". */
export function pbEmailsLive(env: Record<string, string | undefined> = process.env): boolean {
  return emailConfigured(env) && env.PB_RECAP_EMAILS?.trim().toLowerCase() === "on";
}

export interface SendReport {
  live: boolean;
  sent: number;
  failed: number;
  skipped: number;
}

export async function pbQueueSize(): Promise<number | null> {
  try {
    return await prisma.pbRecap.count({ where: { status: "queued" } });
  } catch (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
}

/** Send what's queued: one email per account. Safe to call twice at once, and does nothing until it's switched on. */
export async function sendPbRecaps(origin: string, now = new Date()): Promise<SendReport> {
  const report: SendReport = { live: pbEmailsLive(), sent: 0, failed: 0, skipped: 0 };
  if (!report.live) return report;
  const started = Date.now();
  try {
    const stale = await prisma.pbRecap.updateMany({
      where: { status: "queued", createdAt: { lt: new Date(now.getTime() - STALE_DAYS * 86_400_000) } },
      data: { status: "skipped" },
    });
    report.skipped += stale.count;
    const waiting = await prisma.pbRecap.findMany({
      where: { status: "queued" },
      distinct: ["userId"],
      orderBy: { userId: "asc" },
      take: MAX_PER_RUN,
      select: { userId: true },
    });
    for (const { userId } of waiting) {
      if (Date.now() - started > TIME_LIMIT_MS) break;
      const outcome = await sendToOne(userId, origin).catch((error) => {
        console.error("pb recap failed", error);
        return "failed" as const;
      });
      report[outcome] += 1;
      if (outcome !== "skipped") await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    }
  } catch (error) {
    if (!isMissingTable(error)) throw error;
  }
  return report;
}

async function sendToOne(userId: number, origin: string): Promise<"sent" | "failed" | "skipped"> {
  // Take the rows first. If anything goes wrong after this they stay taken:
  // better a missed email than the same one twice.
  const claim = randomUUID();
  const taken = await prisma.pbRecap.updateMany({
    where: { userId, status: "queued" },
    data: { status: "sending", claim, attempts: { increment: 1 } },
  });
  if (!taken.count) return "skipped";
  const finish = (status: string, where: object = {}) =>
    prisma.pbRecap.updateMany({ where: { claim, status: "sending", ...where }, data: { status, ...(status === "sent" ? { sentAt: new Date() } : {}) } });

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  const prefs = await prisma.emailPreference.findUnique({ where: { userId } });
  const token = unsubscribeToken(userId);
  // No unsubscribe link, no email.
  if (!user || prefs?.pbRecaps === false || !token) {
    await finish("skipped");
    return "skipped";
  }

  const rows = await prisma.pbRecap.findMany({ where: { claim }, orderBy: { id: "asc" } });
  const { lines, good } = await linesFor(userId, rows, origin);
  await finish("skipped", { id: { notIn: good } });
  if (!lines.length) return "skipped";

  const unsubscribe = `${origin}/unsubscribe?t=${token}`;
  const { problem, refused } = await send(user.email, pbMessage(lines, { settings: `${origin}/account#email`, unsubscribe }), {
    idempotencyKey: `pb-${claim}`,
    headers: {
      "List-Unsubscribe": `<${origin}/api/email/unsubscribe?t=${token}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  });
  if (!problem) {
    await finish("sent");
    return "sent";
  }
  // Addresses stay out of the logs.
  console.error(`pb recap not sent: ${problem}`);
  if (refused) await prisma.pbRecap.updateMany({ where: { claim, attempts: { lt: MAX_ATTEMPTS } }, data: { status: "queued", claim: null } });
  await finish("failed");
  return "failed";
}

/** Check everything again at sending time: people unfollow, hide profiles and fix times. */
async function linesFor(
  userId: number,
  rows: Array<{ id: number; swimmerId: number; swimTimeId: number; eventName: string }>,
  origin: string
): Promise<{ lines: PbLine[]; good: number[] }> {
  const ids = [...new Set(rows.map((r) => r.swimmerId))];
  const swimmers = await prisma.swimmer.findMany({
    where: {
      id: { in: ids },
      OR: [{ guardians: { some: { userId } } }, { favorites: { some: { userId } }, NOT: { visibility: HIDDEN } }],
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      guardians: { where: { userId }, select: { userId: true } },
      times: {
        select: {
          id: true, eventName: true, timeInSeconds: true, date: true, meetName: true, course: true,
          splits: { select: { distance: true, splitTime: true, cumulativeSplitTime: true }, orderBy: { distance: "asc" } },
        },
      },
    },
  });
  const cuts = await cutProfiles(swimmers.filter((s) => s.guardians.length).map((s) => s.id));
  const lines: PbLine[] = [];
  const good: number[] = [];
  for (const swimmer of swimmers) {
    const swims = meetsFor(swimmer.times.map((t) => ({ ...t, date: t.date.toISOString() }))).flatMap((m) => m.swims);
    const profile = cuts.get(swimmer.id);
    for (const row of rows.filter((r) => r.swimmerId === swimmer.id)) {
      const swim = swims.find((s) => s.time.id === row.swimTimeId) ?? null;
      const line = swim?.isBest ? pbLine(swimmer, swim, origin, profile ? cutGroup(profile, swim.time.date) : null) : null;
      if (!line) continue;
      lines.push(line);
      good.push(row.id);
    }
  }
  return { lines, good };
}
