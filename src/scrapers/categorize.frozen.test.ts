// The keyword rules are frozen (CATEGORIZATION.md, "Fixing a wrong category"):
// a wrong category is fixed with a taxonomy row, a category definition or a
// manual pin, never with a new keyword. This test fails on any change to the rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { NON_FOOD_RULES, RULES } from "./categorize";

const FROZEN_HASH = "d11393ba4e5129d67a8dd8bb747ce2f257738d9446c5e933f5a3aadef049469b";

test("categorize.ts keyword rules are frozen", () => {
  const hash = createHash("sha256").update(JSON.stringify({ RULES, NON_FOOD_RULES })).digest("hex");
  assert.equal(
    hash,
    FROZEN_HASH,
    "The keyword rules in categorize.ts changed. They are frozen: fix a wrong category with a taxonomy row " +
      "(taxonomy.ts), a category definition (classifier/definitions.md) or a manual pin (CategoryOverride). " +
      "See CATEGORIZATION.md. Only if removing the fallback on purpose, update FROZEN_HASH.",
  );
});
