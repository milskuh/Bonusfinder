// src/scrapers/dedupe-offers.ts
// One-off maintenance: remove offers that are stored twice (same store, product,
// weekly ad, promo label and sale price). They came from isoWeekKey reading the
// machine's time zone: after the Albert Heijn date fix, the scrape on the UTC
// runner no longer matched rows stored with UTC midnight and inserted a second
// row (see offer-plan.ts and offer-dedupe.ts). Per duplicate group the most
// recently created row stays: that is the one the scraper keeps updating.
//
// Only offers still in their validity window are looked at; past-date offers are
// pruned by every scrape anyway.
//
//   npm run db:dedupe-offers            # DRY RUN: counts per store and examples
//   npm run db:dedupe-offers -- --apply # actually delete the duplicate rows
//
// DRY by default because this is destructive. Acts on whatever database your env
// (DATABASE_URL) points at: make sure that's the intended (prod) database.
import { db } from "../lib/db";
import { findDuplicateOffers } from "./offer-dedupe";

const EXAMPLES = 5;

async function main() {
  const apply = process.argv.slice(2).includes("--apply");
  const now = new Date();

  const rows = await db.offer.findMany({
    where: { validUntil: { gte: now } },
    select: {
      id: true,
      supermarketId: true,
      productId: true,
      offerText: true,
      salePrice: true,
      validFrom: true,
      validUntil: true,
      createdAt: true,
      product: { select: { name: true } },
      supermarket: { select: { slug: true } },
    },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));

  const groups = findDuplicateOffers(
    rows.map((r) => ({
      id: r.id,
      supermarketId: r.supermarketId,
      productId: r.productId,
      offerText: r.offerText,
      salePrice: r.salePrice == null ? null : r.salePrice.toString(),
      validFrom: r.validFrom,
      createdAt: r.createdAt,
    })),
  );
  const removeIds = groups.flatMap((g) => g.remove.map((r) => r.id));

  // Per store: active offers now, duplicate rows, active offers after removal.
  const perStore = new Map<string, { active: number; duplicates: number }>();
  for (const r of rows) {
    const s = perStore.get(r.supermarket.slug) ?? { active: 0, duplicates: 0 };
    s.active++;
    perStore.set(r.supermarket.slug, s);
  }
  for (const id of removeIds) perStore.get(byId.get(id)!.supermarket.slug)!.duplicates++;

  console.log(`Active offers: ${rows.length}. Duplicate rows: ${removeIds.length} in ${groups.length} groups.\n`);
  console.table(
    [...perStore.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([slug, s]) => ({ store: slug, active: s.active, duplicates: s.duplicates, after: s.active - s.duplicates })),
  );

  for (const g of groups.slice(0, EXAMPLES)) {
    const keep = byId.get(g.keep.id)!;
    console.log(
      `\n${keep.supermarket.slug} · ${keep.product.name} · ${keep.offerText ?? "-"} · ${keep.salePrice ?? "-"}`,
    );
    for (const r of [keep, ...g.remove.map((x) => byId.get(x.id)!)]) {
      const tag = r.id === keep.id ? "keep  " : "remove";
      console.log(
        `  ${tag} ${r.id}  ${r.validFrom.toISOString()} → ${r.validUntil.toISOString()}  created ${r.createdAt.toISOString()}`,
      );
    }
  }

  if (removeIds.length === 0) {
    console.log("\nNo duplicates. Nothing to do.");
    return;
  }
  if (!apply) {
    console.log(`\nDRY RUN: nothing deleted. Re-run with --apply to delete ${removeIds.length} rows.`);
    return;
  }

  const { count } = await db.offer.deleteMany({ where: { id: { in: removeIds } } });
  console.log(`\nDeleted ${count} duplicate offers.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
