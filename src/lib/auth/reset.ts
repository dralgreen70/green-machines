import { sessionSignature, safeEqual } from "./session";

/**
 * One-time password reset links: emailed to the account, or made by the site admin.
 *
 * The link is "userId.expiry.signature". The signature covers the account's
 * current password hash, so the link stops working the moment the password
 * changes. Nothing is stored, so no database change is needed.
 */
export const RESET_HOURS = 24;
/** Links people ask for themselves are used right away, so they last less. */
export const EMAIL_RESET_MINUTES = 60;

function payload(userId: number, expiry: number, passwordHash: string): string {
  return `reset:${userId}:${expiry}:${passwordHash}`;
}

export function createResetToken(
  user: { id: number; passwordHash: string },
  now = Date.now(),
  minutes = RESET_HOURS * 60
): string | null {
  const expiry = Math.floor(now / 1000) + minutes * 60;
  const signature = sessionSignature(payload(user.id, expiry, user.passwordHash));
  return signature ? `${user.id}.${expiry}.${signature}` : null;
}

/** The account a token is for, before it has been checked. */
export function resetTokenUser(token: unknown): number | null {
  const match = typeof token === "string" ? /^(\d{1,9})\.\d{1,12}\.[\w-]{20,100}$/.exec(token) : null;
  return match ? Number(match[1]) : null;
}

export function verifyResetToken(
  token: string,
  user: { id: number; passwordHash: string },
  now = Date.now()
): boolean {
  if (resetTokenUser(token) !== user.id) return false;
  const [, expiryText, signature] = token.split(".") as [string, string, string];
  const expiry = Number(expiryText);
  if (!(expiry > now / 1000)) return false;
  const expected = sessionSignature(payload(user.id, expiry, user.passwordHash));
  return expected != null && safeEqual(signature, expected);
}
