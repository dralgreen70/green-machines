import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanName,
  isAdminEmail,
  makeInviteCode,
  normalizeEmail,
  normalizeInviteCode,
  passwordProblem,
} from "./account";
import { hashPassword, verifyPassword } from "./password";
import { createSession, userIdFromSession, verifySession } from "./session";

test("emails are trimmed, lowercased and checked", () => {
  assert.equal(normalizeEmail("  Parent@Example.COM "), "parent@example.com");
  assert.equal(normalizeEmail("not an email"), null);
  assert.equal(normalizeEmail("a@b"), null);
  assert.equal(normalizeEmail(42), null);
});

test("passwords need some length and variety", () => {
  assert.ok(passwordProblem("short"));
  assert.ok(passwordProblem("aaaaaaaaaaaa"));
  assert.ok(passwordProblem("x".repeat(201)));
  assert.equal(passwordProblem("lane four butterfly"), null);
});

test("admin emails come from a comma-separated list", () => {
  assert.equal(isAdminEmail("coach@example.com", " Coach@Example.com , other@example.com"), true);
  assert.equal(isAdminEmail("parent@example.com", "coach@example.com"), false);
  assert.equal(isAdminEmail("parent@example.com", ""), false);
});

test("invite codes round-trip however they are typed", () => {
  for (let i = 0; i < 50; i++) {
    const code = makeInviteCode();
    assert.match(code, /^LR-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
    assert.equal(normalizeInviteCode(code), code);
    assert.equal(normalizeInviteCode(code.toLowerCase().replace(/-/g, " ")), code);
    assert.equal(normalizeInviteCode(code.slice(3).replace("-", "")), code);
  }
  assert.equal(normalizeInviteCode("LR-0000-1111"), null);
  assert.equal(normalizeInviteCode("LR-ABC"), null);
  assert.equal(normalizeInviteCode(null), null);
});

test("names are tidied and rejected when odd", () => {
  assert.equal(cleanName("  Ava   Demo "), "Ava Demo");
  assert.equal(cleanName(""), null);
  assert.equal(cleanName("<script>"), null);
  assert.equal(cleanName("x".repeat(61)), null);
});

test("passwords hash with a salt and verify", async () => {
  const a = await hashPassword("lane four butterfly");
  const b = await hashPassword("lane four butterfly");
  assert.notEqual(a, b);
  assert.equal(await verifyPassword("lane four butterfly", a), true);
  assert.equal(await verifyPassword("lane four butterfly!", a), false);
  assert.equal(await verifyPassword("anything", "garbage"), false);
});

test("account sessions carry the user id and can't be forged", () => {
  process.env.SESSION_SECRET = "test-secret";
  const now = Date.now();
  const token = createSession("user-42", 3600, now)!;
  assert.equal(userIdFromSession(token, now), 42);
  assert.equal(userIdFromSession(token, now + 3601_000), null);
  assert.equal(userIdFromSession(token.replace("user-42", "user-43"), now), null);
  assert.equal(userIdFromSession(createSession("upload", 3600, now)!, now), null);
  assert.equal(userIdFromSession(undefined, now), null);
  // An account cookie never counts as an admin or upload-code session.
  assert.equal(verifySession(token, "admin", now), false);
});
