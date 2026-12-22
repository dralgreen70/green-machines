import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed session cookies. A cookie is "role.expiry.signature", signed with
 * SESSION_SECRET (or, if that isn't set, a key derived from ADMIN_PASSWORD),
 * so it can't be forged by typing a value into the browser.
 */
export type Role = "admin" | "upload" | `user-${number}`;

export const ADMIN_COOKIE = "admin_token";
export const UPLOAD_COOKIE = "gm_upload";

function secret(): string | null {
  const explicit = process.env.SESSION_SECRET?.trim();
  if (explicit) return explicit;
  const admin = process.env.ADMIN_PASSWORD;
  return admin ? createHash("sha256").update(`green-machines-session:${admin}`).digest("hex") : null;
}

function sign(payload: string, key: string): string {
  return createHmac("sha256", key).update(payload).digest("base64url");
}

/** Sign text with the site's session key, or null when no key is configured. */
export function sessionSignature(text: string): string | null {
  const key = secret();
  return key ? sign(text, key) : null;
}

export function safeEqual(a: string, b: string): boolean {
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
}

export function createSession(role: Role, maxAgeSeconds: number, now = Date.now()): string | null {
  const key = secret();
  if (!key) return null;
  const payload = `${role}.${Math.floor(now / 1000) + maxAgeSeconds}`;
  return `${payload}.${sign(payload, key)}`;
}

export function verifySession(token: string | undefined, role: Role, now = Date.now()): boolean {
  const key = secret();
  if (!key || !token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [tokenRole, expiry, signature] = parts as [string, string, string];
  if (tokenRole !== role) return false;
  if (!(Number(expiry) > now / 1000)) return false;
  return safeEqual(signature, sign(`${tokenRole}.${expiry}`, key));
}

/** Constant-time check of a typed password or code against the configured one. */
export function codeMatches(input: unknown, expected: string | undefined): boolean {
  if (typeof input !== "string" || !expected) return false;
  return safeEqual(input.trim(), expected.trim());
}

/** Upload access: a parent account, the family upload code, or being signed in as admin. */
export function canUpload(cookies: { get(name: string): { value: string } | undefined }): boolean {
  return (
    userIdFromSession(cookies.get("lr_session")?.value) != null ||
    verifySession(cookies.get(UPLOAD_COOKIE)?.value, "upload") ||
    verifySession(cookies.get(ADMIN_COOKIE)?.value, "admin")
  );
}

/** A parent's account session: the user id, or null if missing, expired or forged. */
export function userIdFromSession(token: string | undefined, now = Date.now()): number | null {
  const role = token?.split(".")[0] ?? "";
  const match = /^user-(\d+)$/.exec(role);
  if (!match) return null;
  return verifySession(token, role as Role, now) ? Number(match[1]) : null;
}
