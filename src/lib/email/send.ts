import { prisma } from "@/lib/prisma";
import { isMissingTable } from "@/lib/auth/viewer";
import type { Message } from "./messages";

/** Most emails of one kind to one account in a day, and the shortest gap between them. */
export const DAILY_LIMIT = 4;
export const MIN_GAP_MS = 2 * 60_000;

export type EmailKind = "reset" | `request:${number}` | "approved";

/** The key and sender address are set. */
export function emailConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.RESEND_API_KEY && env.EMAIL_FROM);
}

/** Email can really go out: it's set up, and the table that prevents flooding is there. */
export async function emailReady(): Promise<boolean> {
  if (!emailConfigured()) return false;
  try {
    await prisma.emailLog.findFirst({ select: { id: true } });
    return true;
  } catch (error) {
    if (!isMissingTable(error)) console.error("email log unavailable", error);
    return false;
  }
}

/** May another email go to this account, given when the last day's were sent? */
export function allowed(sentAt: Date[], now = Date.now()): boolean {
  const recent = sentAt.map((d) => d.getTime()).filter((t) => t > now - 86_400_000);
  return recent.length < DAILY_LIMIT && recent.every((t) => t <= now - MIN_GAP_MS);
}

export interface Delivery {
  /** Why it wasn't accepted, or null when it was. */
  problem: string | null;
  /** The service definitely turned it down, so trying again can't send it twice. */
  refused: boolean;
}

/** Hand one message to Resend, with any extra mail headers. */
export async function send(
  to: string,
  message: Message,
  extra: { headers?: Record<string, string>; idempotencyKey?: string } = {}
): Promise<Delivery> {
  if (!emailConfigured()) return { problem: "Email isn't set up yet.", refused: true };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
        ...(extra.idempotencyKey ? { "Idempotency-Key": extra.idempotencyKey } : {}),
      },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], ...message, ...(extra.headers ? { headers: extra.headers } : {}) }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return { problem: null, refused: false };
    const body = (await res.json().catch(() => ({}))) as { message?: unknown };
    return {
      problem: `${res.status}: ${typeof body.message === "string" ? body.message : "the email service said no"}`,
      refused: res.status < 500,
    };
  } catch {
    return { problem: "Couldn't reach the email service.", refused: false };
  }
}

/** Hand one message to Resend. Returns a reason when it wasn't accepted. */
export async function deliver(to: string, message: Message): Promise<string | null> {
  return (await send(to, message)).problem;
}

/** Email an account, unless it has had too many of these lately. Never throws. */
export async function emailUser(user: { id: number; email: string }, kind: EmailKind, message: Message): Promise<void> {
  try {
    if (!(await emailReady())) return;
    const sent = await prisma.emailLog.findMany({
      where: { userId: user.id, kind, sentAt: { gt: new Date(Date.now() - 86_400_000) } },
      select: { sentAt: true },
    });
    if (!allowed(sent.map((s) => s.sentAt))) return;
    await prisma.emailLog.create({ data: { userId: user.id, kind } });
    const problem = await deliver(user.email, message);
    // The kind and reason only: addresses and links stay out of the logs.
    if (problem) console.error(`email "${kind}" not sent: ${problem}`);
  } catch (error) {
    console.error(`email "${kind}" failed`, error);
  }
}
