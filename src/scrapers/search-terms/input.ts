// src/scrapers/search-terms/input.ts
// The one way to build a product's search-terms input. The backfill export and
// the daily run (rollout step 5) both use it, so both hash a product the same way
// and the cache in ProductSearchTerms stays valid between them.
import type { Prisma } from "@prisma/client";
import { storedEvidence, type StoredProduct } from "../classifier/stored-evidence";
import type { SearchTermsInput } from "./terms";

/** What to select from Product for searchTermsInput(). Labels come from all of a product's offers. */
export const SEARCH_TERMS_SELECT = {
  id: true,
  name: true,
  brand: true,
  description: true,
  subcategory: true,
  offers: { select: { storeCategory: true, supermarket: { select: { slug: true } } } },
} satisfies Prisma.ProductSelect;

/** Name, brand, description and the stores' labels: the same evidence the classifier reads. */
export function searchTermsInput(p: StoredProduct): SearchTermsInput {
  const { input } = storedEvidence(p, new Map());
  return { id: p.id, name: p.name, brand: p.brand, description: input.description, labels: input.labels };
}
