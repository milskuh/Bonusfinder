// src/scrapers/search-terms/overrides.ts
// The search terms a product is indexed with (SEARCH_REDESIGN.md §4.6, D4): the
// cached LLM terms (ProductSearchTerms) with its one-off fix (SearchTermOverride,
// keyed by productMatchKey like CategoryOverride) applied. This is what
// `db:search-terms:backfill -- apply` copies to Product.searchTerms.
import { normalizeTerms } from "./terms";

export interface TermFix {
  add: readonly string[];
  remove: readonly string[];
}

/** The terms minus the fix's removals, plus its additions (normalised, no duplicates). */
export function withFix(terms: readonly string[], fix?: TermFix | null): string[] {
  const base = normalizeTerms(terms);
  if (!fix) return base;
  const remove = new Set(normalizeTerms(fix.remove));
  return normalizeTerms([...base.filter((t) => !remove.has(t)), ...fix.add]);
}

/** Parse a comma-separated list of terms from the command line. */
export const termList = (s: string | undefined): string[] => normalizeTerms((s ?? "").split(","));
