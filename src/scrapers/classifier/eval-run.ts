// src/scrapers/classifier/eval-run.ts
// `npm run eval:categories`: scores a categorisation system against the labelled
// test set and prints a markdown report. READ-ONLY: one select on Product, no writes.
//
//   npm run eval:categories                         # system "stored": what the site shows now
//   npm run eval:categories -- --out report.md      # also write the report to a file
//   npm run eval:categories -- --system taxonomy --evidence offers.json
//
// Systems:
//   stored  Product.category as stored in the database, i.e. what the current code
//           decided at the last scrape (the baseline). Name-only test cases (no
//           product in the database) are scored with today's keyword rules on the
//           name and brand.
//   taxonomy  The new decision (decide.ts): store label map, then keywords within
//           the label's allowed set. Store labels come from --evidence, a file
//           written by `npm run db:scrape -- --dry --dump offers.json`, matched on
//           store + name; a test case missing there uses its stored label (same
//           format for AH, Dirk, DekaMarkt, Hoogvliet, PLUS and Gall). Needs no DB.
//           --no-match overig scores the variant where a multi-category label with
//           no keyword match falls back to OVERIG instead of its main category.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { db } from "../../lib/db";
import { categorize } from "../categorize";
import { decideCategory, type NoMatch } from "../decide";
import { formatReport, score, type GoldenSet, type Prediction } from "./eval";

const GOLDEN_PATH = path.join(__dirname, "golden-set.json");

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** One offer from a dry-scrape dump (run.ts --dump). */
type DumpedOffer = { store: string; name: string; brand: string | null; storeCategory: string | null; description: string | null };

/** Stores whose stored Product.subcategory has the same format as Offer.storeCategory. */
const LABEL_IN_SUBCATEGORY = new Set(["ah", "dirk", "dekamarkt", "hoogvliet", "plus", "gall"]);

function taxonomySystem(golden: GoldenSet, evidencePath: string | undefined, noMatch: NoMatch) {
  const dump: DumpedOffer[] = evidencePath ? JSON.parse(readFileSync(evidencePath, "utf8")) : [];
  const byKey = new Map(dump.map((o) => [`${o.store}|${o.name}`, o]));
  let fromDump = 0;
  const result = score(golden.items, (item): Prediction => {
    const store = item.store ?? "";
    const o = byKey.get(`${store}|${item.name}`);
    if (o) fromDump++;
    const storeCategory = o ? o.storeCategory : LABEL_IN_SUBCATEGORY.has(store) ? item.storeLabel : null;
    const d = decideCategory(
      { store, name: item.name, hints: [o?.brand ?? item.brand, o?.description], storeCategory },
      noMatch,
    );
    return { category: d.category, source: d.categorySource };
  });
  return { result, note: `evidence from the dump for ${fromDump}/${golden.items.length} items` };
}

async function main() {
  const system = arg("system") ?? "stored";
  if (system !== "stored" && system !== "taxonomy") {
    throw new Error(`Unknown --system "${system}". Available: stored, taxonomy`);
  }

  const golden = JSON.parse(readFileSync(GOLDEN_PATH, "utf8")) as GoldenSet;
  if (system === "taxonomy") {
    const noMatch = (arg("no-match") ?? "main") as NoMatch;
    const { result, note } = taxonomySystem(golden, arg("evidence"), noMatch);
    const report = formatReport(
      result,
      `Category eval: system "taxonomy" (no match → ${noMatch}), ${new Date().toISOString().slice(0, 10)} (test set v${golden.version}, ${golden.items.length} items; ${note})`,
    );
    const out = arg("out");
    if (out) writeFileSync(out, report);
    console.log(report);
    return;
  }

  const ids = golden.items.map((i) => i.productId).filter((id): id is string => id != null);
  const products = await db.product.findMany({
    where: { id: { in: ids } },
    select: { id: true, category: true, categorySource: true },
  });
  const stored = new Map(products.map((p) => [p.id, p]));

  const result = score(golden.items, (item): Prediction => {
    if (item.productId) {
      const p = stored.get(item.productId);
      return p ? { category: p.category, source: p.categorySource } : { category: null };
    }
    const hints = [item.brand].filter(Boolean) as string[];
    return { category: categorize(item.name, hints, { source: item.store }), source: "keywords (name only)" };
  });

  const report = formatReport(
    result,
    `Category eval: system "${system}", ${new Date().toISOString().slice(0, 10)} (test set v${golden.version}, ${golden.items.length} items)`,
  );
  const out = arg("out");
  if (out) writeFileSync(out, report);
  console.log(report);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
