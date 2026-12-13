// src/lib/search/audit.ts
// `npm run db:search:audit -- "cola"` (SEARCH_REDESIGN.md §4.6): what the site's
// search finds for a query and why. READ-ONLY. For each result: its score, its
// name and brand, the search terms it's indexed with, and where each query word
// matched (terms, name or brand). Start here when a search gives a wrong result,
// then fix it with a prompt rule or a one-off override
// (db:search-terms:backfill -- override).
//
//   npm run db:search:audit -- "cola"          # products on offer now or later, as the feed searches
//   npm run db:search:audit -- "cola" --all    # every product, as /api/products/search searches
import { db } from "../db";
import { allProductsScope, findProducts, onOfferScope } from "../queries/search";
import { indexProduct } from "./match";

async function main() {
  const q = process.argv.slice(2).find((a) => !a.startsWith("--"));
  if (!q) throw new Error('Usage: npm run db:search:audit -- "<query>" [--all]');
  const all = process.argv.includes("--all");
  const search = await findProducts(q, { scope: all ? allProductsScope : onOfferScope(new Date()) });

  const how =
    search.mode === "prefix" ? `the last word completed to "${search.completion}"` : search.mode === "exact" ? "whole words" : "nothing to match";
  console.log(`"${q}" → words [${search.words.join(", ")}], ${how}: ${search.hits.length} products (${all ? "all products" : "on offer now or later"}).`);
  if (search.hits.length === 0) return;

  const products = new Map(
    (await db.product.findMany({
      where: { id: { in: search.hits.map((h) => h.id) } },
      select: { id: true, name: true, nameEn: true, brand: true, searchTerms: true },
    })).map((p) => [p.id, p]),
  );
  for (const h of search.hits) {
    const p = products.get(h.id)!;
    const ix = indexProduct(p, p.searchTerms);
    const where = search.words.map((w) => `${w}→${ix.termWords.has(w) ? "terms" : ix.nameWords.has(w) ? "name" : "brand"}`);
    console.log(`  ${String(h.score).padStart(2)}  ${p.name}${p.brand ? ` — ${p.brand}` : ""}  [${p.searchTerms.join(", ") || "no terms"}]  ${where.join(" ")}  ${p.id}`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
