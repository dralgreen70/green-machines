import type { Visibility } from "./types";

export function normalizeVisibility(value: unknown): Visibility {
  if (value === "public" || value === "team") return value;
  return "private";
}

export function fullName(firstName: string, lastName: string): string {
  return `${firstName.trim()} ${lastName.trim()}`.trim() || "Swimmer";
}

/** First name plus last initial. Used for minors and any non-public profile. */
export function safeDisplayName(firstName: string, lastName: string): string {
  const first = firstName.trim();
  const last = lastName.trim();
  if (!first && !last) return "Swimmer";
  if (!last) return first;
  if (!first) return `${last[0]!.toUpperCase()}.`;
  return `${first} ${last[0]!.toUpperCase()}.`;
}

export function splitPersonName(name: string): {
  firstName: string;
  lastName: string;
} {
  const trimmed = name.trim().replace(/\s+/g, " ");
  if (!trimmed) return { firstName: "", lastName: "" };
  if (trimmed.includes(",")) {
    const [last, rest] = trimmed.split(",", 2);
    const first = (rest ?? "").trim().split(" ")[0] ?? "";
    return { firstName: first, lastName: (last ?? "").trim() };
  }
  const parts = trimmed.split(" ");
  if (parts.length === 1) return { firstName: parts[0]!, lastName: "" };
  return {
    firstName: parts.slice(0, -1).join(" "),
    lastName: parts[parts.length - 1]!,
  };
}

export function ageInYears(
  dateOfBirth: Date | string,
  now = new Date()
): number | null {
  const dob = dateOfBirth instanceof Date ? dateOfBirth : new Date(dateOfBirth);
  if (Number.isNaN(dob.getTime())) return null;
  let age = now.getFullYear() - dob.getFullYear();
  const month = now.getMonth() - dob.getMonth();
  if (month < 0 || (month === 0 && now.getDate() < dob.getDate())) age -= 1;
  return age;
}

/**
 * Minors stay minors. Unknown age stays minor. An explicit adult flag is
 * honored only when age and date of birth do not say otherwise.
 */
export function profileIsMinor(input: {
  isMinor?: boolean | null;
  age?: number | null;
  dateOfBirth?: Date | string | null;
  now?: Date;
}): boolean {
  if (input.age != null && Number.isFinite(input.age)) return input.age < 18;
  if (input.dateOfBirth) {
    const age = ageInYears(input.dateOfBirth, input.now);
    if (age != null) return age < 18;
  }
  if (input.isMinor === false) return false;
  return true;
}

/** On-screen label. Full names require the local reveal toggle. */
export function raceLabel(
  firstName: string,
  lastName: string,
  opts: {
    revealFullName?: boolean;
  }
): string {
  if (opts.revealFullName) return fullName(firstName, lastName);
  return safeDisplayName(firstName, lastName);
}

/**
 * Name safe to put in a link. Minors are always initials. Adults are spelled
 * out only when the profile is explicitly public.
 */
export function shareLabel(
  firstName: string,
  lastName: string,
  opts: {
    isMinor?: boolean | null;
    visibility?: string | null;
    age?: number | null;
    dateOfBirth?: Date | string | null;
  }
): string {
  const minor = profileIsMinor(opts);
  const visibility = normalizeVisibility(opts.visibility);
  if (!minor && visibility === "public") return fullName(firstName, lastName);
  return safeDisplayName(firstName, lastName);
}
