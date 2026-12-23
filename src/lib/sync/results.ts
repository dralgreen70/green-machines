/** Team or first-name spellings a family typed: a comma list or an array, tidied and without repeats. */
export function cleanNames(input: unknown): string[] {
  const parts = typeof input === "string" ? input.split(",") : Array.isArray(input) ? input : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    if (typeof part !== "string") continue;
    const text = part.replace(/\s+/g, " ").trim();
    const key = text.toLowerCase();
    if (!text || text.length > 60 || !/[a-z0-9]/i.test(text) || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out.slice(0, 8);
}
