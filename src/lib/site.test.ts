import assert from "node:assert/strict";
import { test } from "node:test";
import { shareOrigin } from "./site";

test("shared links use the real domain, except on previews", () => {
  assert.equal(shareOrigin("https://green-machines.vercel.app"), "https://www.lanereel.com");
  assert.equal(shareOrigin("https://www.lanereel.com"), "https://www.lanereel.com");
  assert.equal(shareOrigin("https://green-machines-abc.vercel.app"), "https://green-machines-abc.vercel.app");
  assert.equal(shareOrigin("http://localhost:3000"), "http://localhost:3000");
});
