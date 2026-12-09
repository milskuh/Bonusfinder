// src/scrapers/decide.ts
// The category decision for one scraped product (CATEGORIZATION_REDESIGN.md §4.4),
// shared by every scraper:
//
//   1. the store label allows exactly one category  → that category, `source`
//   2. otherwise the keyword fallback, limited to the label's allowed set (all
//      categories when there is no usable label)       → `rule`
//   3. nothing matches → the label's main category when it has one, else OVERIG
//
// A manual pin (CategoryOverride) is applied later, in persist.ts. From rollout
// step 4 the classifier slots in between 1 and 2.
import { Category, CategorySource } from "@prisma/client";
import { categorizeWithin } from "./categorize";
import { labelVerdict, type LabelVerdict } from "./taxonomy";

export interface Evidence {
  /** Scraper slug, e.g. "ah". */
  store: string;
  name: string;
  /** Extra keyword text (brand, subtitle, pack size), used when the name has none. */
  hints?: (string | null | undefined)[];
  /** The store's raw label or path (ScrapedOffer.storeCategory). */
  storeCategory: string | null | undefined;
}

export interface Decision {
  category: Category;
  categorySource: CategorySource;
  verdict: LabelVerdict;
}

/** What a multi-category label falls back to when no keyword matches (eval knob). */
export type NoMatch = "main" | "overig";

export function decideCategory(e: Evidence, noMatch: NoMatch = "main"): Decision {
  const verdict = labelVerdict(e.store, e.storeCategory);
  const allowed = verdict.kind === "mapped" ? verdict.allowed : null;

  if (allowed?.length === 1) {
    return { category: allowed[0], categorySource: CategorySource.source, verdict };
  }
  // No `source` here: categorize.ts's Gall default ("everything is alcohol") would
  // push gift and glassware tiles under an unknown label into ALCOHOL. Gall's drink
  // aisles get the same result from the map (ALCOHOL is their main category).
  const byKeyword = categorizeWithin(e.name, e.hints ?? [], { allowed });
  return {
    category: byKeyword ?? (noMatch === "main" ? allowed?.[0] : undefined) ?? Category.OVERIG,
    categorySource: CategorySource.rule,
    verdict,
  };
}
