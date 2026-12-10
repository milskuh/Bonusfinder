// robots.txt (GSC indexing task I4): a noindex page must not be blocked, or
// Google can't see the noindex. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import robots from "./robots";

test("robots.txt blocks the API and /mcp, not the noindex account pages", () => {
  const { rules } = robots();
  const rule = Array.isArray(rules) ? rules[0] : rules;
  const list = (x: string | string[] | undefined) => (Array.isArray(x) ? x : x ? [x] : []);
  assert.deepEqual(list(rule.disallow), ["/api/", "/mcp"]);
  assert.ok(list(rule.allow).includes("/api/offers"));
  for (const path of ["/sign-in", "/sign-up", "/basket", "/favorites"])
    assert.ok(!list(rule.disallow).some((d) => path.startsWith(d)), path);
});
