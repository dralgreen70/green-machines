import { normalizeName } from "../uploads/plan";

/**
 * Does what someone typed find this swimmer? A first name (or the start of
 * one) is enough. After it, a last name has to be just the initial or the
 * whole name, so typing guesses doesn't reveal the name we keep private.
 */
export function searchMatches(query: string, swimmer: { firstName: string; lastName: string }): boolean {
  const words = query.trim().split(/\s+/).map(normalizeName).filter(Boolean);
  const first = normalizeName(swimmer.firstName);
  const last = normalizeName(swimmer.lastName);
  if (!first) return false;
  const isFirst = (text: string) =>
    text.length >= 2 && (first.startsWith(text) || (first.length >= 3 && text.startsWith(first)));
  if (words.length && isFirst(words.join(""))) return true;
  for (let i = 1; i < words.length; i += 1) {
    const typedLast = words.slice(i).join("");
    if (isFirst(words.slice(0, i).join("")) && (typedLast === last || (typedLast.length === 1 && last.startsWith(typedLast)))) {
      return true;
    }
  }
  return false;
}
