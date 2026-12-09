// src/scrapers/categories-audit.ts
// Read-only audit of how the products on the site (those with a current offer) are
// categorised: how each category was decided, the classifier's reason, and which
// fix applies when it's wrong (CATEGORIZATION.md, "Fixing a wrong category").
// NEVER writes.
//
//   npm run db:categories:audit                    # per category: products and how they were decided
//   npm run db:categories:audit -- VLEES [50]      # every product in one category (capped)
//   npm run db:categories:audit -- --find wortels  # a reported product: evidence, decision, the fix to use
//   npm run db:categories:audit -- --review        # the review list: store and classifier disagree
//   npm run db:categories:audit -- --overrides     # the manual category pins
//   npm run db:categories:audit -- --unmapped      # store labels on current offers missing from taxonomy.ts
//
// Sources: `source` = a store label that allows one category (taxonomy.ts),
// `llm` = the cached classifier result, `manual` = a pin (CategoryOverride),
// `rule` = the frozen keyword fallback (no label and no classifier result yet).
// "⚑ next: X" means the next scrape or db:recategorize moves the product to X.
import { Category, CategorySource } from "@prisma/client";
import { db } from "../lib/db";
import { storedEvidence } from "./classifier/stored-evidence";
import { productMatchKey } from "./product-match";
import { redecide, type Redecision } from "./redecide";
import { labelVerdict } from "./taxonomy";

const current = () => ({ offers: { some: { validUntil: { gte: new Date() } } } });

/** What to change when a product decided this way is wrong. */
const FIX: Record<CategorySource, string> = {
  source: "The store label decides. If the label's mapping is wrong, correct its row in taxonomy.ts (fixes every product under that label). If only the store filed this one product wrong, pin it.",
  llm: "The classifier decided. If the category definition is unclear, sharpen it in classifier/definitions.md or add a worked example, bump PROMPT_VERSION, then `db:classify -- --stale` and `db:recategorize -- --dry`. For a one-off, pin it.",
  rule: "The keyword fallback decided (no label that settles it, no classifier result yet). It gets a classifier result in the next run once CLASSIFIER_MODEL is set; to fix it now, pin it.",
  manual: "A manual pin decides. Change or remove its CategoryOverride row.",
};

const conf = (c: number | null) => (c == null ? "" : ` ${c}`);
const line = (r: Redecision) =>
  `  ${r.name} [${r.stores}] {${r.fromSource}${conf(r.fromConfidence)}}` +
  (r.to !== r.from ? `  ⚑ next: ${r.to} (${r.toSource})` : "") +
  (r.conflict ? `  ⚠ ${r.conflict}` : "") +
  (r.reason ? `\n      classifier: ${r.reason}` : "");

async function overview() {
  const rows = await redecide(current());
  const byCat = new Map<Category, Redecision[]>();
  for (const r of rows) (byCat.get(r.from) ?? byCat.set(r.from, []).get(r.from)!).push(r);
  const table = [...byCat]
    .map(([category, list]) => {
      const n = (s: CategorySource) => list.filter((r) => r.fromSource === s).length;
      return { category, products: list.length, source: n("source"), llm: n("llm"), rule: n("rule"), manual: n("manual"), "moves next run": list.filter((r) => r.to !== r.from).length };
    })
    .sort((a, b) => b.products - a.products);
  console.log(`\n${rows.length} products with a current offer, by category and how it was decided:\n`);
  console.table(table);
  console.log(`Review list: ${rows.filter((r) => r.conflict).length} (--review). Pass a category name to list it, or --find <text> for one product.`);
}

async function oneCategory(wanted: Category, limit: number) {
  const rows = (await redecide({ ...current(), category: wanted })).sort((a, b) => a.name.localeCompare(b.name));
  console.log(`\n${wanted}: ${rows.length} product(s) with a current offer\n`);
  for (const r of rows.slice(0, limit)) console.log(line(r));
  if (rows.length > limit) console.log(`  … ${rows.length - limit} more (raise the limit to see them)`);
}

async function find(text: string) {
  const now = new Date();
  const products = await db.product.findMany({
    where: { ...current(), name: { contains: text, mode: "insensitive" } },
    take: 20,
    select: {
      id: true, name: true, brand: true, description: true, subcategory: true, contentAmount: true, contentUnit: true,
      offers: { where: { validUntil: { gte: now } }, select: { storeCategory: true, supermarket: { select: { slug: true } } } },
      classification: { select: { category: true, confidence: true, isFood: true, reason: true, model: true } },
    },
  });
  if (products.length === 0) {
    console.log(`No product with a current offer has "${text}" in its name.`);
    return;
  }
  const decided = new Map((await redecide({ id: { in: products.map((p) => p.id) } })).map((r) => [r.id, r]));
  for (const p of products) {
    const r = decided.get(p.id)!;
    const ev = storedEvidence(p, new Map());
    const key = productMatchKey({ name: p.name, brand: p.brand, contentAmount: p.contentAmount == null ? null : Number(p.contentAmount), contentUnit: p.contentUnit });
    const c = p.classification;
    console.log(`\n${p.name}${p.brand ? ` — ${p.brand}` : ""}`);
    console.log(`  stores:      ${ev.input.stores.join(", ")}`);
    console.log(`  labels:      ${ev.input.labels.length ? ev.input.labels.map((l) => `"${l}"`).join(", ") : "none"}`);
    console.log(`  allowed:     ${ev.input.allowed ? ev.input.allowed.join(", ") : "any category"}`);
    console.log(`  category:    ${r.from} (${r.fromSource}${conf(r.fromConfidence)})${r.to !== r.from ? `, next run: ${r.to} (${r.toSource})` : ""}`);
    console.log(`  classifier:  ${c ? `${c.category}, ${c.confidence}${c.isFood ? "" : ", not food"} (${c.model}): ${c.reason}` : "no result yet"}`);
    if (r.conflict) console.log(`  review:      ${r.conflict}`);
    console.log(`  fix:         ${FIX[r.toSource]}`);
    console.log(`  pin key:     ${key}`);
  }
}

async function review() {
  const rows = (await redecide(current())).filter((r) => r.conflict).sort((a, b) => a.name.localeCompare(b.name));
  console.log(`\n${rows.length} product(s) on the review list (settle each with a pin, or fix the label row or definition):\n`);
  for (const r of rows) console.log(line(r));
}

async function listOverrides() {
  const pins = await db.categoryOverride.findMany({ orderBy: { updatedAt: "desc" } });
  console.log(`\n${pins.length} manual category override(s):\n`);
  for (const p of pins) console.log(`  ${p.productMatchKey} → ${p.category}${p.note ? `  (${p.note})` : ""}`);
  if (pins.length === 0) console.log("  (none yet)");
}

/**
 * Store labels on current offers (Offer.storeCategory) that taxonomy.ts doesn't
 * list, with the number of offers under each. Products under them get no help
 * from the label until it is mapped.
 */
async function listUnmapped() {
  const offers = await db.offer.findMany({
    where: { validUntil: { gte: new Date() }, storeCategory: { not: null } },
    select: { storeCategory: true, supermarket: { select: { slug: true } } },
  });
  const counts = new Map<string, number>();
  for (const o of offers) {
    if (labelVerdict(o.supermarket.slug, o.storeCategory).kind !== "unknown") continue;
    const key = `${o.supermarket.slug}: "${o.storeCategory}"`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  console.log(`\n${offers.length} current offers carry a store label; ${counts.size} label(s) not in taxonomy.ts:\n`);
  for (const [key, n] of [...counts].sort((a, b) => b[1] - a[1])) console.log(`  ${key} (${n} offers)`);
}

async function main() {
  const [arg, second] = process.argv.slice(2);
  if (arg === "--overrides") return listOverrides();
  if (arg === "--unmapped") return listUnmapped();
  if (arg === "--review") return review();
  if (arg === "--find") {
    if (!second) throw new Error("Usage: --find <part of the product name>");
    return find(second);
  }
  if (!arg) return overview();
  const wanted = arg.toUpperCase() as Category;
  if (!(wanted in Category)) throw new Error(`Unknown category "${arg}". Valid: ${Object.keys(Category).join(", ")}`);
  return oneCategory(wanted, second ? Number(second) : 500);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
