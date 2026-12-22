import { safeEqual, sessionSignature } from "../auth/session";

/**
 * The link in every PB email that turns them off without signing in. It can
 * only change that one setting, for one account, so it doesn't expire.
 */
const signed = (userId: number) => sessionSignature(`pb-emails:${userId}`);

export function unsubscribeToken(userId: number): string | null {
  const signature = signed(userId);
  return signature ? `${userId}.${signature}` : null;
}

export function unsubscribeUser(token: unknown): number | null {
  const match = typeof token === "string" ? /^(\d{1,9})\.([\w-]{20,100})$/.exec(token) : null;
  if (!match) return null;
  const userId = Number(match[1]);
  const expected = signed(userId);
  return expected && safeEqual(match[2]!, expected) ? userId : null;
}
