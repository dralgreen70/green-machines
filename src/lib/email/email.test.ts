import assert from "node:assert/strict";
import { test } from "node:test";
import { approvedMessage, requestMessage, resetMessage } from "./messages";
import { allowed, DAILY_LIMIT, emailConfigured } from "./send";

test("an account can't be flooded", () => {
  const now = Date.now();
  const ago = (minutes: number) => new Date(now - minutes * 60_000);
  assert.equal(allowed([], now), true);
  assert.equal(allowed([ago(1)], now), false);
  assert.equal(allowed([ago(5)], now), true);
  assert.equal(allowed(Array.from({ length: DAILY_LIMIT }, (_, i) => ago(10 + i * 10)), now), false);
  assert.equal(allowed(Array.from({ length: DAILY_LIMIT }, () => ago(60 * 25)), now), true);
});

test("email is off until both settings are there", () => {
  assert.equal(emailConfigured({}), false);
  assert.equal(emailConfigured({ RESEND_API_KEY: "x" }), false);
  assert.equal(emailConfigured({ RESEND_API_KEY: "x", EMAIL_FROM: "LaneReel <hi@x.test>" }), true);
});

test("typed names can't add markup or extra subject lines", () => {
  const m = requestMessage('<b>Av"ery</b>\r\nBcc: x T.', "mom@x.test", "https://x.test/account");
  assert.ok(!/[\r\n]/.test(m.subject));
  assert.ok(!m.html.includes("<b>"));
  assert.ok(approvedMessage("Avery T.", "https://x.test/account").html.includes("Avery T."));
});

test("the reset link is in both versions of the email", () => {
  const url = "https://x.test/reset#5.1.abc";
  const m = resetMessage(url, 60);
  assert.ok(m.text.includes(url) && m.html.includes(`href="${url}"`));
});
