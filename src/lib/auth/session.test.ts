import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { codeMatches, createSession, verifySession } from "./session";

describe("signed sessions", () => {
  process.env.ADMIN_PASSWORD = "pool-party";
  delete process.env.SESSION_SECRET;

  it("accepts its own tokens and refuses forged, expired, or other-role ones", () => {
    const token = createSession("upload", 60)!;
    assert.ok(verifySession(token, "upload"));
    assert.ok(!verifySession(token, "admin"));
    assert.ok(!verifySession("authenticated", "admin"));
    assert.ok(!verifySession(token.replace(/.$/, (c) => (c === "A" ? "B" : "A")), "upload"));
    const [role, , sig] = token.split(".");
    assert.ok(!verifySession(`${role}.9999999999.${sig}`, "upload"), "can't extend the expiry");
    assert.ok(!verifySession(createSession("upload", 60, Date.now() - 120_000)!, "upload"));
  });

  it("invalidates every session when the password changes", () => {
    const token = createSession("admin", 60)!;
    process.env.ADMIN_PASSWORD = "new-password";
    assert.ok(!verifySession(token, "admin"));
    process.env.ADMIN_PASSWORD = "pool-party";
  });

  it("checks codes", () => {
    assert.ok(codeMatches(" splash ", "splash"));
    assert.ok(!codeMatches("splash", undefined));
    assert.ok(!codeMatches(42, "42"));
  });
});
