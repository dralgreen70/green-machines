import { existsSync } from "node:fs";

export type PostgresDatabaseUrl =
  | { ok: true; url: string; protocol: "postgres" | "postgresql" }
  | { ok: false; message: string };

const MISSING_MESSAGE =
  "DATABASE_URL is empty. Add the Postgres connection string as an Actions secret named DATABASE_URL (GitHub Settings → Secrets and variables → Actions). Use the same value as the Vercel project's DATABASE_URL. It must start with postgresql:// or postgres://.";

const SQLITE_MESSAGE =
  "DATABASE_URL is a SQLite file URL. Prisma's datasource provider is postgresql (prisma/schema.prisma), so the weekly sync cannot open file:./prisma/dev.db. Set the DATABASE_URL Actions secret to the Vercel Postgres connection string (postgresql:// or postgres://).";

const PROTOCOL_MESSAGE =
  "DATABASE_URL must start with postgresql:// or postgres:// so it matches the Prisma PostgreSQL datasource. The weekly sync writes to that database directly.";

/**
 * Turn a copied env assignment or quoted URL into the bare connection string.
 * Does not log or return the original value on failure.
 */
export function normalizeDatabaseUrl(raw: string | undefined): string {
  let value = raw?.trim() ?? "";

  for (let attempt = 0; attempt < 2 && value; attempt++) {
    if (/^DATABASE_URL\s*=\s*/i.test(value)) {
      value = value.replace(/^DATABASE_URL\s*=\s*/i, "").trim();
    }
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1).trim();
    }
  }

  return value;
}

export function resolvePostgresDatabaseUrl(
  raw: string | undefined
): PostgresDatabaseUrl {
  const url = normalizeDatabaseUrl(raw);

  if (!url) {
    return { ok: false, message: MISSING_MESSAGE };
  }

  if (/^(file|sqlite):/i.test(url)) {
    return { ok: false, message: SQLITE_MESSAGE };
  }

  const protocolMatch = /^(postgres|postgresql):\/\//i.exec(url);
  if (!protocolMatch) {
    return { ok: false, message: PROTOCOL_MESSAGE };
  }

  const protocol = protocolMatch[1].toLowerCase() as "postgres" | "postgresql";
  return { ok: true, url, protocol };
}

/**
 * Prisma CLI loads `.env`, but `tsx scripts/sync-times.ts` does not.
 * Keep an already-provided URL (GitHub Actions secret or the shell) and
 * only fill DATABASE_URL from `.env` when it is missing.
 */
export function loadDatabaseUrlFromEnvFile(): void {
  if (process.env.DATABASE_URL?.trim()) return;
  if (!existsSync(".env")) return;
  process.loadEnvFile(".env");
}

export function readDatabaseUrlFromEnv(): PostgresDatabaseUrl {
  loadDatabaseUrlFromEnvFile();
  const resolved = resolvePostgresDatabaseUrl(process.env.DATABASE_URL);
  if (resolved.ok) {
    process.env.DATABASE_URL = resolved.url;
  }
  return resolved;
}
