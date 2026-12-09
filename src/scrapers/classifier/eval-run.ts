// src/scrapers/classifier/eval-run.ts
// `npm run eval:categories`: scores a categorisation system against the labelled
// test set and prints a markdown report. READ-ONLY: one select on Product, no writes.
//
//   npm run eval:categories                         # system "stored": what the site shows now
//   npm run eval:categories -- --out report.md      # also write the report to a file
//
// Systems:
//   stored  Product.category as stored in the database, i.e. what the current code
//           decided at the last scrape (the baseline). Name-only test cases (no
//           product in the database) are scored with today's keyword rules on the
//           name and brand.
// Later rollout steps add the new pipeline as a second system.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { db } from "../../lib/db";
import { categorize } from "../categorize";
import { formatReport, score, type GoldenSet, type Prediction } from "./eval";

const GOLDEN_PATH = path.join(__dirname, "golden-set.json");

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const system = arg("system") ?? "stored";
  if (system !== "stored") throw new Error(`Unknown --system "${system}". Available: stored`);

  const golden = JSON.parse(readFileSync(GOLDEN_PATH, "utf8")) as GoldenSet;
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
