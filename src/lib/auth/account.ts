import { randomInt } from "node:crypto";

/** Rules and formats for family accounts. No database access here. */

export const USER_COOKIE = "lr_session";
export const USER_SESSION_DAYS = 60;
export const INVITE_DAYS = 14;

export function normalizeEmail(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const email = input.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

/** A reason the password won't do, or null when it's fine. */
export function passwordProblem(input: unknown): string | null {
  if (typeof input !== "string" || input.length < 10) return "Use at least 10 characters.";
  if (input.length > 200) return "That password is too long.";
  if (/^(.)\1+$/.test(input)) return "Pick something harder to guess.";
  return null;
}

/** Comma-separated ADMIN_EMAILS: accounts that may claim swimmers nobody manages yet. */
export function isAdminEmail(email: string, list = process.env.ADMIN_EMAILS ?? ""): boolean {
  return list
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .includes(email.toLowerCase());
}

// No 0/O, 1/I/L: codes get read aloud and typed on phones.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/** "LR-7KQ4-M9TX": about 40 bits, single use, expires. */
export function makeInviteCode(): string {
  const pick = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return `LR-${pick()}-${pick()}`;
}

/** Accept "lr 7kq4 m9tx", "7KQ4M9TX" and similar. */
export function normalizeInviteCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const raw = input.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^LR/, "");
  if (raw.length !== 8 || [...raw].some((c) => !ALPHABET.includes(c))) return null;
  return `LR-${raw.slice(0, 4)}-${raw.slice(4)}`;
}

export function cleanName(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const name = input.trim().replace(/\s+/g, " ");
  if (!name || name.length > 60 || /[<>{}]/.test(name)) return null;
  return name;
}
