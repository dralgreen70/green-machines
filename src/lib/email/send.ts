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

/** Hand one message to Resend. Returns a reason when it wasn't accepted. */
export async function deliver(to: string, message: Message): Promise<string | null> {
  if (!emailConfigured()) return "Email isn't set up yet.";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], ...message }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return null;
    const body = (await res.json().catch(() => ({}))) as { message?: unknown };
    return `${res.status}: ${typeof body.message === "string" ? body.message : "the email service said no"}`;
  } catch {
    return "Couldn't reach the email service.";
  }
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
