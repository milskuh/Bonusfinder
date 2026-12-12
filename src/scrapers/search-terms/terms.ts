// src/scrapers/search-terms/terms.ts
// Search terms per product (SEARCH_REDESIGN.md §4.1): one shared prompt
// (prompt.md), one validated list of terms per product, cached per product by
// inputHash. The Max-plan backfill writes results through batch files (batches.ts);
// the daily scrape will call Haiku 5.5 with the same prompt and checks (step 5).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

/** Bump when prompt.md changes meaning; every cached result is then redone. */
export const PROMPT_VERSION = "2";

const PROMPT_PATH = path.join(__dirname, "prompt.md");
let promptText: string | null = null;

/** The shared prompt: rules and worked examples. Line endings are normalised so a
 *  Windows checkout (CRLF) and the Linux scrape hash it the same. */
export function prompt(): string {
  return (promptText ??= readFileSync(PROMPT_PATH, "utf8").replace(/\r\n/g, "\n"));
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** PROMPT_VERSION plus a short hash of prompt.md, so an edit without a bump still invalidates the cache. */
export function promptVersion(): string {
  return `${PROMPT_VERSION}+${sha256(prompt()).slice(0, 8)}`;
}

/** What the model sees for one product (one JSON line in a batch). */
export interface SearchTermsInput {
  id: string;
  name: string;
  brand: string | null;
  description: string | null;
  /** The stores' own category labels or paths. */
  labels: string[];
}

/** The cache key: the evidence and the prompt version. Order-insensitive for labels; the id is left out. */
export function inputHash(input: SearchTermsInput): string {
  return sha256(
    JSON.stringify({
      name: input.name,
      brand: input.brand,
      description: input.description,
      labels: [...input.labels].sort(),
      prompt: promptVersion(),
    }),
  );
}

export const inputLine = (i: SearchTermsInput) => JSON.stringify(i);

/** Limits on what is stored. The prompt asks for 4 to 14 terms; a few more are tolerated. */
export const MAX_TERMS = 20;
export const MAX_TERM_LENGTH = 40;

export const ResultSchema = z.object({
  id: z.string(),
  terms: z.array(z.string()).min(1),
});

export interface SearchTerms {
  id: string;
  terms: string[];
}

/** Lowercase, trim and squash spaces; drop empty and duplicate terms, keeping the first. */
export function normalizeTerms(terms: readonly string[]): string[] {
  const out: string[] = [];
  for (const t of terms) {
    const n = t.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}

/** Validate one raw result against its input: schema, id, and the limits. */
export function checkResult(
  input: SearchTermsInput,
  raw: unknown,
): { ok: true; value: SearchTerms } | { ok: false; error: string } {
  const parsed = ResultSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  if (parsed.data.id !== input.id) return { ok: false, error: `id ${parsed.data.id} does not match ${input.id}` };
  const terms = normalizeTerms(parsed.data.terms);
  if (terms.length === 0) return { ok: false, error: "no terms" };
  if (terms.length > MAX_TERMS) return { ok: false, error: `${terms.length} terms, at most ${MAX_TERMS}` };
  const long = terms.find((t) => t.length > MAX_TERM_LENGTH);
  if (long) return { ok: false, error: `term longer than ${MAX_TERM_LENGTH} characters: "${long}"` };
  return { ok: true, value: { id: input.id, terms } };
}
