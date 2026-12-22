import assert from "node:assert/strict";
import { test } from "node:test";
import { createResetToken, RESET_HOURS, resetTokenUser, verifyResetToken } from "./reset";
import { userIdFromSession } from "./session";

const user = { id: 42, passwordHash: "salt.hash" };

test("a reset link works once, for its own account, until it expires", () => {
  process.env.SESSION_SECRET = "test-secret";
  const now = Date.now();
  const token = createResetToken(user, now)!;
  assert.equal(resetTokenUser(token), 42);
  assert.equal(verifyResetToken(token, user, now), true);
  // Used: the password hash has changed.
  assert.equal(verifyResetToken(token, { ...user, passwordHash: "salt.newhash" }, now), false);
  assert.equal(verifyResetToken(token, user, now + RESET_HOURS * 3600_000 + 1000), false);
  assert.equal(verifyResetToken(token, { ...user, id: 43 }, now), false);
});

test("reset links can't be altered or used as a sign-in cookie", () => {
  process.env.SESSION_SECRET = "test-secret";
  const token = createResetToken(user)!;
  const [id, expiry, signature] = token.split(".") as [string, string, string];
  assert.equal(verifyResetToken(`${id}.${Number(expiry) + 999}.${signature}`, user), false);
  assert.equal(verifyResetToken(`43.${expiry}.${signature}`, { ...user, id: 43 }), false);
  assert.equal(userIdFromSession(token), null);
  for (const bad of [null, 5, "", "42", "42.1.x", "a.b.c"]) assert.equal(resetTokenUser(bad), null);
});
