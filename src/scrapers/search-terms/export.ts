// src/scrapers/search-terms/export.ts
// `npm run db:search-terms:export`: writes search-terms inputs to batch files for
// Claude Code subagents (the Max-plan route, SEARCH_REDESIGN.md §4.1). Read-only:
// one select on Product with its offers.
//
//   npm run db:search-terms:export -- --out <dir> --snapshot src/lib/search/snapshot.json [--batch-size 170]
//
// --snapshot exports exactly the products in a golden-set snapshot (the prompt
// pilot, rollout step 2). Then check the results with
//   npm run eval:search -- --system terms --results <dir>
import path from "node:path";
import { readFileSync } from "node:fs";
import { db } from "../../lib/db";
import { storedEvidence } from "../classifier/stored-evidence";
import { writeBatches } from "./batches";
import type { SearchTermsInput } from "./terms";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const out = arg("out");
  const snapshotPath = arg("snapshot");
  if (!out || !snapshotPath) throw new Error("usage: --out <dir> --snapshot <snapshot.json> [--batch-size N]");
  const size = Number(arg("batch-size") ?? 170);
  const ids: string[] = JSON.parse(readFileSync(snapshotPath, "utf8")).products.map((p: { id: string }) => p.id);

  const products = await db.product.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      name: true,
      brand: true,
      description: true,
      subcategory: true,
      offers: { select: { storeCategory: true, supermarket: { select: { slug: true } } } },
    },
  });
  const order = new Map(ids.map((id, i) => [id, i]));
  products.sort((a, b) => order.get(a.id)! - order.get(b.id)!);

  const inputs: SearchTermsInput[] = products.map((p) => {
    const { input } = storedEvidence(p, new Map());
    return { id: p.id, name: p.name, brand: p.brand, description: input.description, labels: input.labels };
  });
  const names = writeBatches(inputs, path.resolve(out), size);
  console.log(`${inputs.length} of ${ids.length} products → ${names.length} batches in ${path.resolve(out, "batches")}`);
  if (inputs.length < ids.length) console.log(`${ids.length - inputs.length} snapshot products no longer exist in the database.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
