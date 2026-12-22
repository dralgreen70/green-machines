/** LaneReel's public address, used in metadata and in links people send each other. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.lanereel.com").replace(/\/+$/, "");

/** Older addresses that serve the same live site and database. */
const LIVE_ALIASES = ["https://green-machines.vercel.app", "https://lanereel.com"];

/** Address for links in emails: always the real site in production, whatever host was asked for. */
export function emailOrigin(origin: string): string {
  return process.env.VERCEL_ENV === "production" ? SITE_URL : shareOrigin(origin);
}

/**
 * Address to put in a shared link. Live aliases become the real domain;
 * preview and local builds keep their own, since their data can differ.
 */
export function shareOrigin(origin: string): string {
  return LIVE_ALIASES.includes(origin) ? SITE_URL : origin;
}
