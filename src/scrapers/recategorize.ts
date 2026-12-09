// src/scrapers/recategorize.ts
// Re-run the full category decision (redecide.ts, CATEGORIZATION_REDESIGN.md §4.4)
// over every stored product and write the result.
//
//   npm run db:recategorize -- --dry [--evidence offers.json] [--out diff.json]
//   npm run db:recategorize -- [--evidence offers.json]
//
// Always run --dry first: it prints what moves where and writes the full diff to
// --out (default .categorize-backfill/recategorize-diff.json). Applying needs the
// owner's OK, because the database in .env is production.
//
// Until rollout step 2 fills Offer.storeCategory in production, pass the
// dry-scrape dump the backfill used with --evidence: without it, the labels of
// stores that don't keep them in Product.subcategory (Jumbo, Lidl, Aldi, …) are
// missing.
//
// A `rule` decision is left alone (D5): a product with neither a single-category
// label nor a classifier result keeps its current category until it reappears in
// an offer. The dry run reports how many of those the keyword fallback would
// move, for information only. Products without any offer left (the scrape
// deletes expired offers) have no store, so no label applies to them.
//
// Only Product.category, categorySource and categoryConfidence are written.
// Idempotent: a second run changes nothing.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { CategorySource } from "@prisma/client";
import { db } from "../lib/db";
import { FOOD_CATEGORIES } from "./classifier/eval";
import { loadDump } from "./classifier/stored-evidence";
import { changes, redecide, writeDecisions } from "./redecide";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const count = <T,>(xs: T[], key: (x: T) => string) =>
  xs.reduce<Record<string, number>>((acc, x) => ((acc[key(x)] = (acc[key(x)] ?? 0) + 1), acc), {});
const byCount = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1]);

async function main() {
  const dry = process.argv.includes("--dry");
  const evidencePath = arg("evidence");
  const out = arg("out") ?? path.join(".categorize-backfill", "recategorize-diff.json");
  if (!evidencePath) console.warn("No --evidence dump: labels of stores that don't keep them in Product.subcategory will be missing.");

  const rows = await redecide({}, loadDump(evidencePath));
  const keptRule = rows.filter((r) => r.toSource === CategorySource.rule);
  const decided = rows.filter((r) => r.toSource !== CategorySource.rule);
  const changed = decided.filter(changes);
  const moves = changed.filter((r) => r.to !== r.from);
  const currentMoves = moves.filter((r) => r.current);
  const foodOut = moves.filter((r) => FOOD_CATEGORIES.has(r.from) && !FOOD_CATEGORIES.has(r.to));
  const conflicts = decided.filter((r) => r.conflict);
  const keptWouldMove = keptRule.filter((r) => r.to !== r.from);

  console.log(`${dry ? "[dry] " : ""}Loaded ${rows.length} products (${rows.filter((r) => r.current).length} with a current offer). ` +
    `Classifier results used: ${rows.filter((r) => r.reason !== null).length} (${rows.filter((r) => r.stale).length} with changed evidence since classification).`);
  console.log("Decisions by source:", JSON.stringify(count(rows, (r) => r.toSource)));
  console.log(`Left alone (rule, D5): ${keptRule.length}; the keyword fallback would move ${keptWouldMove.length} of them (not written).`);
  console.log(`\nTo write: ${changed.length} products. Category moves: ${moves.length} (${currentMoves.length} with a current offer); ` +
    `provenance only: ${changed.length - moves.length}.`);
  console.log(`Moves out of a food category into a non-food one or Overig: ${foodOut.length} (${foodOut.filter((r) => r.current).length} current).`);
  console.log(`Review list (conflicts): ${conflicts.length} (${conflicts.filter((r) => r.current).length} current).`);

  console.log("\nMoves per transition (top 40):");
  console.table(byCount(count(moves, (r) => `${r.from} → ${r.to}`)).slice(0, 40).map(([transition, n]) => ({ transition, n })));

  const net: Record<string, { in: number; out: number }> = {};
  for (const m of moves) {
    (net[m.to] ??= { in: 0, out: 0 }).in++;
    (net[m.from] ??= { in: 0, out: 0 }).out++;
  }
  console.log("Per category:");
  console.table(
    Object.entries(net)
      .map(([category, v]) => ({ category, in: v.in, out: v.out, net: v.in - v.out }))
      .sort((a, b) => b.net - a.net),
  );

  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ moves, conflicts, keptWouldMove }, null, 1));
  console.log(`Full diff written to ${out}.`);

  if (dry) {
    console.log("Dry run: nothing written. Re-run without --dry to apply.");
    return;
  }
  console.log(`Done. Updated ${await writeDecisions(changed)} product rows.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
