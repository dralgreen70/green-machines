import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  normalizeDatabaseUrl,
  resolvePostgresDatabaseUrl,
} from "./database-url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

test("normalizeDatabaseUrl strips quotes and an env assignment", () => {
  assert.equal(
    normalizeDatabaseUrl('  DATABASE_URL="postgresql://user:pass@localhost:5432/app"  '),
    "postgresql://user:pass@localhost:5432/app"
  );
  assert.equal(
    normalizeDatabaseUrl("'postgres://user:pass@localhost/app'"),
    "postgres://user:pass@localhost/app"
  );
});

test("resolvePostgresDatabaseUrl accepts postgres and postgresql URLs", () => {
  const postgresql = resolvePostgresDatabaseUrl(
    "postgresql://user:pass@db.example:5432/green?sslmode=require"
  );
  assert.equal(postgresql.ok, true);
  if (postgresql.ok) {
    assert.equal(postgresql.protocol, "postgresql");
    assert.equal(
      postgresql.url,
      "postgresql://user:pass@db.example:5432/green?sslmode=require"
    );
  }

  const postgres = resolvePostgresDatabaseUrl(
    "postgres://user:pass@db.example:5432/green"
  );
  assert.equal(postgres.ok, true);
  if (postgres.ok) assert.equal(postgres.protocol, "postgres");
});

test("resolvePostgresDatabaseUrl rejects the old SQLite file URL", () => {
  for (const raw of [
    "file:./prisma/dev.db",
    "file:./dev.db",
    '"file:./prisma/dev.db"',
    "sqlite:./dev.db",
    "DATABASE_URL=file:./prisma/dev.db",
  ]) {
    const result = resolvePostgresDatabaseUrl(raw);
    assert.equal(result.ok, false, raw);
    if (!result.ok) {
      assert.match(result.message, /SQLite file URL/);
    }
  }

  const leaked = resolvePostgresDatabaseUrl(
    "file:./prisma/dev.db?password=secret-password"
  );
  assert.equal(leaked.ok, false);
  if (!leaked.ok) {
    assert.equal(leaked.message.includes("secret-password"), false);
  }
});

test("resolvePostgresDatabaseUrl rejects an empty or non-postgres URL", () => {
  const missing = resolvePostgresDatabaseUrl("   ");
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.match(missing.message, /empty/);

  const mysql = resolvePostgresDatabaseUrl("mysql://user:pass@localhost/app");
  assert.equal(mysql.ok, false);
  if (!mysql.ok) assert.match(mysql.message, /postgresql:\/\//);
});

test("weekly sync workflow uses the Postgres secret and does not commit SQLite", () => {
  const workflow = readFileSync(
    path.join(root, ".github/workflows/sync-times.yml"),
    "utf8"
  );

  assert.match(workflow, /DATABASE_URL:\s*\$\{\{\s*secrets\.DATABASE_URL\s*\}\}/);
  assert.doesNotMatch(workflow, /file:/);
  assert.doesNotMatch(workflow, /prisma\/dev\.db/);
  assert.doesNotMatch(workflow, /git commit/);
  assert.match(workflow, /db:check-url/);
});

test(".env.example documents a Postgres URL", () => {
  const example = readFileSync(path.join(root, ".env.example"), "utf8");
  assert.match(example, /postgresql:\/\//);
  assert.doesNotMatch(example, /file:/);
});
