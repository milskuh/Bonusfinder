// src/scrapers/decide.ts
// The category decision for one scraped product (CATEGORIZATION_REDESIGN.md §4.4),
// shared by every scraper:
//
//   1. the store label allows exactly one category  → that category, `source`
//   2. otherwise the keyword fallback, limited to the label's allowed set (all
//      categories when there is no usable label)       → `rule`
//   3. nothing matches → the label's main category when it has one, else OVERIG
//
// A manual pin (CategoryOverride) is applied later, in persist.ts. With a
// classifier result, decideWithClassifier() puts the classifier between 1 and 2.
import { Category, CategorySource } from "@prisma/client";
import { categorizeWithin } from "./categorize";
import type { Classification, Confidence } from "./classifier/classify";
import { FOOD_CATEGORIES } from "./classifier/eval";
import { labelVerdict, type LabelVerdict } from "./taxonomy";

export interface Evidence {
  /** Scraper slug, e.g. "ah". */
  store: string;
  name: string;
  /** Extra keyword text (brand, subtitle, pack size), used when the name has none. */
  hints?: (string | null | undefined)[];
  /** The store's raw label or path (ScrapedOffer.storeCategory). */
  storeCategory: string | null | undefined;
  /**
   * The label verdict, when the caller already combined several stores' labels
   * (§4.4: a product sold at several stores). Otherwise looked up from store + label.
   */
  verdict?: LabelVerdict;
}

export interface Decision {
  category: Category;
  categorySource: CategorySource;
  verdict: LabelVerdict;
}

/** What a multi-category label falls back to when no keyword matches (eval knob). */
export type NoMatch = "main" | "overig";

export function decideCategory(e: Evidence, noMatch: NoMatch = "main"): Decision {
  const verdict = e.verdict ?? labelVerdict(e.store, e.storeCategory);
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

export interface FinalDecision extends Decision {
  /** The classifier's confidence when it decided (`llm`), else null. */
  confidence: Confidence | null;
  /** Why this product belongs on the review list, or null (§4.4, D3). */
  conflict: string | null;
}

const isFood = (c: Category) => FOOD_CATEGORIES.has(c);

/** Product.categoryConfidence (0–1) for a classifier confidence level. */
export const CONFIDENCE_SCORE: Record<Confidence, number> = { high: 0.9, medium: 0.6, low: 0.3 };

/**
 * The full decision with a classifier result (§4.4 and D3). Without one (no key,
 * API down, invalid answer) it is decideCategory(), recorded as `rule` so the
 * product is classified again on the next run.
 *
 * - Single-category label: the store wins. If the classifier is sure the product
 *   isn't food while the label is a food category, it goes to OVERIG instead;
 *   any other confident disagreement only flags it for review.
 * - Otherwise the classifier decides within the allowed set: low confidence, or
 *   "not food" for a food category, means OVERIG. When nothing in the set fits
 *   and the classifier is sure, its own choice wins and the product is flagged.
 */
export function decideWithClassifier(e: Evidence, c: Classification | null, noMatch: NoMatch = "main"): FinalDecision {
  const base = decideCategory(e, noMatch);
  const { verdict } = base;
  if (!c) return { ...base, confidence: null, conflict: null };

  if (base.categorySource === CategorySource.source) {
    const store = base.category;
    const says = c.outsideAllowed ?? c.category;
    if (c.confidence === "high" && !c.isFood && isFood(store)) {
      return { category: Category.OVERIG, categorySource: CategorySource.llm, verdict, confidence: c.confidence, conflict: `not food, under a ${store} label` };
    }
    const conflict = c.confidence === "high" && says !== store ? `store says ${store}, classifier says ${says}` : null;
    return { ...base, confidence: null, conflict };
  }

  const llm = (category: Category, conflict: string | null): FinalDecision => ({
    category, categorySource: CategorySource.llm, verdict, confidence: c.confidence, conflict,
  });
  if (c.confidence === "low") return llm(Category.OVERIG, null);
  let category = c.category;
  let conflict: string | null = null;
  if (c.outsideAllowed) {
    conflict = `label allows ${verdict.kind === "mapped" ? verdict.allowed.join("/") : "?"}, classifier says ${c.outsideAllowed}`;
    if (c.confidence === "high") category = c.outsideAllowed;
  }
  if (!c.isFood && isFood(category)) return llm(Category.OVERIG, conflict ?? `not food, classified as ${category}`);
  return llm(category, conflict);
}
