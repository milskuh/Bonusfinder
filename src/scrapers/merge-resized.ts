// src/scrapers/merge-resized.ts
// One-off maintenance for the deals the 9 December 2026 scrape stored twice: Aldi
// started sending a pack size for them, the match key changed, and the scrape put
// each deal on a new product while the old offer stayed on the site until it
// expired (see size-change.ts, which keeps that from happening again).
//
// A pair is two running offers of one store with the same name, brand, weekly ad
// and sale price on two products, where:
//   * both products are on offer at this store only,
//   * the newer product has no other offer anywhere,
//   * exactly one of the two offers was written by the latest scrape, and it is
//     the newer product's. Offer.url was added before that scrape, so it is set
//     on every offer the scrape wrote from a store page and null on the old ones.
// Per pair the older product stays, with its English name, category pin,
// classifier result and favourites. It takes the newer product's pack size,
// description, image, link and category (decided by the new code), and the newer
// offer; the old offer is deleted. Price history, ended offers (DealArchive),
// favourites and basket items of the newer product move to the older one, then
// the newer product is deleted.
//
//   npm run db:merge-resized            # DRY RUN: the pairs and what moves
//   npm run db:merge-resized -- --apply # merge them
//
// DRY by default. Acts on whatever database DATABASE_URL points at.
import { CategorySource } from "@prisma/client";
import { db } from "../lib/db";
import { redecide, writeDecisions } from "./redecide";
import { dealKey } from "./size-change";

interface Pair {
  store: string;
  name: string;
  keepProductId: string;
  dropProductId: string;
  keepOfferId: string;
  dropOfferId: string;
  keepSize: string;
  dropSize: string;
  nameEn: string | null;
}

async function findPairs(): Promise<Pair[]> {
  const now = new Date();
  const offers = await db.offer.findMany({
    where: { validUntil: { gte: now } },
    select: {
      id: true,
      supermarketId: true,
      salePrice: true,
      validFrom: true,
      url: true,
      supermarket: { select: { slug: true } },
      product: {
        select: {
          id: true,
          name: true,
          brand: true,
          nameEn: true,
          createdAt: true,
          contentAmount: true,
          contentUnit: true,
          offers: { select: { supermarketId: true } },
        },
      },
    },
  });

  const groups = new Map<string, typeof offers>();
  for (const o of offers) {
    const k = `${o.supermarketId}::${dealKey({
      name: o.product.name,
      brand: o.product.brand,
      salePrice: o.salePrice == null ? null : Number(o.salePrice),
      validFrom: o.validFrom,
    })}`;
    groups.set(k, [...(groups.get(k) ?? []), o]);
  }

  const pairs: Pair[] = [];
  for (const g of groups.values()) {
    if (g.length !== 2 || g[0].product.id === g[1].product.id) continue;
    const [keep, drop] = [...g].sort((a, b) => a.product.createdAt.getTime() - b.product.createdAt.getTime());
    const thisStoreOnly = g.every((o) => o.product.offers.every((x) => x.supermarketId === o.supermarketId));
    if (!thisStoreOnly || drop.product.offers.length !== 1) continue;
    if (!(drop.url != null && keep.url == null)) continue;
    const size = (o: (typeof g)[number]) =>
      o.product.contentAmount == null ? "-" : `${Number(o.product.contentAmount)} ${o.product.contentUnit ?? ""}`.trim();
    pairs.push({
      store: keep.supermarket.slug,
      name: keep.product.name,
      keepProductId: keep.product.id,
      dropProductId: drop.product.id,
      keepOfferId: keep.id,
      dropOfferId: drop.id,
      keepSize: size(keep),
      dropSize: size(drop),
      nameEn: keep.product.nameEn,
    });
  }
  return pairs.sort((a, b) => a.store.localeCompare(b.store) || a.name.localeCompare(b.name));
}

async function merge(p: Pair): Promise<void> {
  await db.$transaction(async (tx) => {
    const drop = await tx.product.findUniqueOrThrow({ where: { id: p.dropProductId } });
    const keep = await tx.product.findUniqueOrThrow({ where: { id: p.keepProductId } });
    await tx.product.update({
      where: { id: keep.id },
      data: {
        contentAmount: drop.contentAmount,
        contentUnit: drop.contentUnit,
        description: drop.description ?? undefined,
        imageUrl: drop.imageUrl ?? undefined,
        url: drop.url ?? undefined,
        subcategory: drop.subcategory ?? undefined,
        ...(keep.categorySource === CategorySource.manual
          ? {}
          : { category: drop.category, categorySource: drop.categorySource }),
      },
    });
    await tx.offer.delete({ where: { id: p.keepOfferId } });
    await tx.offer.update({ where: { id: p.dropOfferId }, data: { productId: keep.id } });
    await tx.priceHistory.updateMany({ where: { productId: drop.id }, data: { productId: keep.id } });
    // Ended offers (deal-archive.ts) are keyed by their own offer id, so they move without clashing.
    await tx.dealArchive.updateMany({ where: { productId: drop.id }, data: { productId: keep.id } });
    // Favourites and basket items: a user who has both keeps the older one.
    for (const table of ["favorite", "basketItem"] as const) {
      const delegate = tx[table] as unknown as {
        findMany(a: object): Promise<{ id: string; userId: string }[]>;
        deleteMany(a: object): Promise<unknown>;
        updateMany(a: object): Promise<unknown>;
      };
      const both = (await delegate.findMany({ where: { productId: keep.id }, select: { id: true, userId: true } })).map(
        (r) => r.userId,
      );
      await delegate.deleteMany({ where: { productId: drop.id, userId: { in: both } } });
      await delegate.updateMany({ where: { productId: drop.id }, data: { productId: keep.id } });
    }
    await tx.product.delete({ where: { id: drop.id } });
  });
}

async function main() {
  const apply = process.argv.slice(2).includes("--apply");
  const pairs = await findPairs();
  const dropIds = pairs.map((p) => p.dropProductId);
  const [favourites, basket, history, archived] = [
    await db.favorite.count({ where: { productId: { in: dropIds } } }),
    await db.basketItem.count({ where: { productId: { in: dropIds } } }),
    await db.priceHistory.count({ where: { productId: { in: dropIds } } }),
    await db.dealArchive.count({ where: { productId: { in: dropIds } } }),
  ];

  const perStore = new Map<string, number>();
  for (const p of pairs) perStore.set(p.store, (perStore.get(p.store) ?? 0) + 1);
  console.log(`Deals stored twice after a pack-size change: ${pairs.length}`, Object.fromEntries(perStore));
  console.log(`On the newer products, to move: ${history} price points, ${archived} ended offers, ${favourites} favourites, ${basket} basket items.`);
  console.log(`Older products with an English name: ${pairs.filter((p) => p.nameEn).length}.\n`);
  for (const p of pairs) console.log(`  ${p.store} · ${p.name} (${p.nameEn ?? "no English name"}): size ${p.keepSize} → ${p.dropSize}`);

  if (pairs.length === 0) return console.log("\nNothing to merge.");
  if (!apply) return console.log(`\nDRY RUN: nothing written. Re-run with --apply to merge ${pairs.length} pairs.`);

  let done = 0;
  for (const p of pairs) {
    try {
      await merge(p);
      done++;
    } catch (err) {
      console.error(`  failed: ${p.store} · ${p.name}`, err);
    }
  }
  // The full decision for the kept products (pins, store labels, classifier), as a scrape does.
  const rows = (await redecide({ id: { in: pairs.map((p) => p.keepProductId) } })).filter(
    (r) => r.toSource !== CategorySource.rule,
  );
  await writeDecisions(rows);
  console.log(`\nMerged ${done} of ${pairs.length} pairs.`);
  if (done < pairs.length) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
