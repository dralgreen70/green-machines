import assert from "node:assert/strict";
import { test } from "node:test";
import { pbEmailsLive } from "./send";
import { unsubscribeToken, unsubscribeUser } from "./unsubscribe";

test("an unsubscribe link works for its own account only", () => {
  process.env.SESSION_SECRET = "test-secret";
  const token = unsubscribeToken(12)!;
  assert.equal(unsubscribeUser(token), 12);
  assert.equal(unsubscribeUser(token.replace("12.", "13.")), null);
  for (const bad of [null, "", "12", "12.x", `${token}x`]) assert.equal(unsubscribeUser(bad), null);
  process.env.SESSION_SECRET = "another";
  assert.equal(unsubscribeUser(token), null);
});

test("nothing is live until it's switched on, even with email set up", () => {
  const email = { RESEND_API_KEY: "x", EMAIL_FROM: "LaneReel <hi@x.test>" };
  assert.equal(pbEmailsLive(email), false);
  assert.equal(pbEmailsLive({ ...email, PB_RECAP_EMAILS: "off" }), false);
  assert.equal(pbEmailsLive({ PB_RECAP_EMAILS: "on" }), false);
  assert.equal(pbEmailsLive({ ...email, PB_RECAP_EMAILS: "on" }), true);
});
