// src/scrapers/match-report.ts
// Read-only report on product matching and the price history: a baseline to
// measure later matching changes against. NEVER writes: every query runs in a
// READ ONLY transaction (Postgres refuses any write in it) with a statement
// timeout, and match-report.test.ts fails if this file gains a create, update,
// upsert or delete call. The arithmetic lives in match-report-calc.ts (tested).
//
//   npm run db:match-report
//
// Prints Markdown to stdout and writes the same to logs/match-report-<date>.md
// (/logs/ is git-ignored).
//
// "This week" is the moment the script runs; "next week" is the same moment
// seven days later. An offer counts when it runs at that moment. That is one
// fixed rule for every store, not each store's own folder day.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Prisma } from "@prisma/client";
import { db } from "../lib/db";
import {
  archiveTable,
  coverage,
  duplicateDeals,
  historyStats,
  matchParts,
  NEAR_MATCH_JACCARD,
  NEAR_MATCH_KINDS,
  nearMatches,
  productCounts,
  sizeGapsByStore,
  storesByProduct,
  SUSPECT_FACTOR,
  suspectLinks,
  type ArchiveWeekRow,
  type CoverageRow,
  type HistoryWeekRow,
  type NearMatchKind,
  type ProductCounts,
  type ReportOffer,
  type ReportProduct,
} from "./match-report-calc";

const READ_ONLY = "SET TRANSACTION READ ONLY";
const TIMEOUT = "SET LOCAL statement_timeout = 30000";

/** Run one query in a read-only transaction with a 30-second statement timeout. */
async function readOnly<T>(query: Prisma.PrismaPromise<T>): Promise<T> {
  const [, , result] = await db.$transaction([db.$executeRawUnsafe(READ_ONLY), db.$executeRawUnsafe(TIMEOUT), query]);
  return result;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const NEAR_MATCH_LIMIT = 100;
const SUSPECT_LIMIT = 100;

const KIND_LABEL: Record<NearMatchKind, string> = {
  size: "zelfde woorden, andere grootte",
  words: `zelfde grootte en merk, woorden ≥ ${NEAR_MATCH_JACCARD * 100}% gelijk`,
  brand: `zelfde grootte, één zonder merk, woorden ≥ ${NEAR_MATCH_JACCARD * 100}% gelijk`,
};

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

const nl = (n: number, digits = 0) =>
  n.toLocaleString("nl-NL", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const pctText = (p: number | null) => (p == null ? "–" : `${nl(p, 1)}%`);
const euro = (n: number) => `€ ${nl(n, 2)}`;
const cell = (s: string | null | undefined) => (s ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim() || "–";
const amsterdamDate = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Europe/Amsterdam" });
const amsterdamTime = (d: Date) =>
  d.toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam", dateStyle: "medium", timeStyle: "short" });

function table(head: string[], rows: (string | number)[][]): string {
  return [
    `| ${head.join(" | ")} |`,
    `|${head.map(() => "---").join("|")}|`,
    ...rows.map((r) => `| ${r.map((c) => (typeof c === "number" ? nl(c) : c)).join(" | ")} |`),
  ].join("\n");
}

function coverageTable(rows: CoverageRow[]): string {
  return table(
    ["Categorie", "Producten (supermarkt)", "Bij ≥ 2 supermarkten", "%", "Gall & Gall", "Gall & Gall en supermarkt"],
    rows.map((r) => [r.category, r.products, r.multi, pctText(r.pct), r.gall, r.gallAlsoSupermarket]),
  );
}

/** One row of the product-count table: the label, the total, then each count with its share. */
function countsRow(label: string, c: ProductCounts): string[] {
  const share = (n: number) => `${nl(n)} (${pctText(c.total ? Math.round((n / c.total) * 1000) / 10 : null)})`;
  return [label, nl(c.total), ...[c.noBrand, c.noNameBrand, c.noBrandNorNameBrand, c.noStoreSize, c.noSize, c.labelName].map(share)];
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

async function main() {
  const now = new Date();
  const next = new Date(now.getTime() + WEEK_MS);

  const supermarkets = await readOnly(db.supermarket.findMany({ select: { slug: true, name: true }, orderBy: { slug: "asc" } }));
  const storeName = new Map(supermarkets.map((s) => [s.slug, s.name]));

  const products: ReportProduct[] = (
    await readOnly(
      db.product.findMany({
        select: { id: true, name: true, brand: true, nameBrand: true, category: true, contentAmount: true, contentUnit: true },
      }),
    )
  ).map((p) => ({ ...p, contentAmount: p.contentAmount == null ? null : Number(p.contentAmount) }));
  const byId = new Map(products.map((p) => [p.id, p]));

  const offers: ReportOffer[] = (
    await readOnly(
      db.offer.findMany({
        where: { validUntil: { gte: now } },
        select: {
          productId: true,
          validFrom: true,
          validUntil: true,
          pricePerUnit: true,
          pricePerUnitOf: true,
          salePrice: true,
          supermarket: { select: { slug: true } },
        },
      }),
    )
  ).map((o) => ({
    productId: o.productId,
    store: o.supermarket.slug,
    validFrom: o.validFrom,
    validUntil: o.validUntil,
    pricePerUnit: o.pricePerUnit == null ? null : Number(o.pricePerUnit),
    pricePerUnitOf: o.pricePerUnitOf,
    salePrice: o.salePrice == null ? null : Number(o.salePrice),
  }));

  const historyRows = await readOnly(
    db.$queryRaw<HistoryWeekRow[]>(Prisma.sql`
      SELECT s.slug AS store,
             to_char(date_trunc('week', (h."recordedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Amsterdam'), 'YYYY-MM-DD') AS week,
             count(*)::int AS points,
             (count(*) FILTER (WHERE h."isOffer"))::int AS "offerPoints",
             (count(*) FILTER (WHERE h."isOffer" AND h."dealKind" IS NOT NULL))::int AS "offerWithDeal",
             (count(*) FILTER (WHERE NOT h."isOffer"))::int AS "regularPoints",
             min(h."recordedAt") AS first,
             max(h."recordedAt") AS last
      FROM "PriceHistory" h
      JOIN "Supermarket" s ON s.id = h."supermarketId"
      GROUP BY 1, 2`),
  );

  const archiveRows = await readOnly(
    db.$queryRaw<ArchiveWeekRow[]>(Prisma.sql`
      SELECT s.slug AS store,
             to_char(date_trunc('week', (a."archivedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Amsterdam'), 'YYYY-MM-DD') AS week,
             count(*)::int AS rows
      FROM "DealArchive" a
      JOIN "Supermarket" s ON s.id = a."supermarketId"
      GROUP BY 1, 2`),
  );

  // --- calculations --------------------------------------------------------
  const categoryOf = new Map(products.map((p) => [p.id, p.category as string]));
  const thisWeek = coverage(categoryOf, offers, now);
  const nextWeek = coverage(categoryOf, offers, next);
  const storesNow = storesByProduct(offers, now);
  const near = nearMatches(products, storesNow, NEAR_MATCH_LIMIT);
  const suspect = suspectLinks(offers, now);
  const history = historyStats(historyRows);
  const archive = archiveTable(archiveRows, supermarkets.map((s) => s.slug));
  const countsAll = productCounts(products);
  const countsCurrent = productCounts(products.filter((p) => storesNow.has(p.id)));
  const sizeGaps = sizeGapsByStore(offers, byId, now);
  const duplicates = duplicateDeals(offers, byId, now);
  const sum = (f: (r: (typeof sizeGaps)[number]) => number) => sizeGaps.reduce((n, r) => n + f(r), 0);
  const sizeTotal = { offers: sum((r) => r.offers), noStoreSize: sum((r) => r.noStoreSize), noSize: sum((r) => r.noSize), pct: null as number | null };
  sizeTotal.pct = sizeTotal.offers ? Math.round((sizeTotal.noSize / sizeTotal.offers) * 1000) / 10 : null;

  // Cheapest running unit price per product, for the near-match lines.
  const ppuNow = new Map<string, string>();
  const cheapest = new Map<string, { price: number; unit: string }>();
  for (const o of offers) {
    if (o.pricePerUnit == null || !o.pricePerUnitOf || o.validFrom > now || o.validUntil < now) continue;
    const prev = cheapest.get(o.productId);
    if (!prev || o.pricePerUnit < prev.price) cheapest.set(o.productId, { price: o.pricePerUnit, unit: o.pricePerUnitOf });
  }
  for (const [id, c] of cheapest) ppuNow.set(id, `${euro(c.price)}/${c.unit}`);

  const side = (id: string) => {
    const p = byId.get(id)!;
    // Up to three decimals: 0,748 kg and 0,75 kg are different match keys and must look different.
    const keySize = matchParts(p).size;
    const size =
      p.contentAmount != null && p.contentUnit
        ? `${p.contentAmount.toLocaleString("nl-NL", { maximumFractionDigits: 3 })} ${p.contentUnit}`
        : keySize
          ? `${keySize} (uit naam)`
          : "–";
    const where = [...(storesNow.get(id) ?? [])].sort().join(", ");
    return `${cell(p.name)} · merk ${cell(p.brand)} · nameBrand ${cell(p.nameBrand)} · ${size} · ${where} · ${ppuNow.get(id) ?? "–"}`;
  };

  // --- output ---------------------------------------------------------------
  const store = (slug: string) => storeName.get(slug) ?? slug;
  const thisTotal = thisWeek.at(-1)!;
  const nextTotal = nextWeek.at(-1)!;
  const lines: string[] = [
    `# Meetrapport matching en prijshistorie, ${amsterdamDate(now)}`,
    "",
    `Gemaakt: ${amsterdamTime(now)} (Amsterdam). Alleen gelezen, niets geschreven.`,
    "",
    `"Deze week" = acties die lopen op het moment van meten; "volgende week" = acties die lopen op precies zeven dagen later (${amsterdamTime(next)}). Supermarkten zijn alle winkels behalve Gall & Gall; Gall & Gall staat in eigen kolommen.`,
    "",
    "## Kerncijfers",
    "",
    table(
      ["Meting", "Deze week", "Volgende week"],
      [
        ["Producten met lopende actie bij een supermarkt", thisTotal.products, nextTotal.products],
        ["Daarvan bij ≥ 2 supermarkten", thisTotal.multi, nextTotal.multi],
        ["Percentage", pctText(thisTotal.pct), pctText(nextTotal.pct)],
        ["Producten met lopende actie bij Gall & Gall", thisTotal.gall, nextTotal.gall],
        ["Rijen in DealArchive (totaal)", archive.total, "–"],
        ["Acties zonder verpakkingsgrootte", `${nl(sizeTotal.noSize)} van ${nl(sizeTotal.offers)} (${pctText(sizeTotal.pct)})`, "–"],
        ["Dubbele acties (zelfde winkel, week, naam, merk en prijs op twee producten)", duplicates.length, "–"],
      ],
    ),
    "",
    "## 1. Dekking per categorie",
    "",
    "### Deze week",
    "",
    coverageTable(thisWeek),
    "",
    "### Volgende week",
    "",
    coverageTable(nextWeek),
    "",
    "## 2. Bijna-matches (kandidaten voor de gouden testset)",
    "",
    `Alleen producten met een lopende actie. Een paar dat bij beide alleen in dezelfde ene winkel ligt, telt niet: dat zijn twee artikelen. "Merk" is het merkveld, of \`nameBrand\` als dat leeg is. Per kant: naam · merk · nameBrand · verpakking · winkels · laagste prijs per eenheid.`,
    "",
    table(
      ["Soort", "Paren"],
      NEAR_MATCH_KINDS.map((k) => [KIND_LABEL[k], near.totals[k]]),
    ),
    "",
    `De eerste ${near.pairs.length}, de soorten om en om, hoogste woordoverlap eerst:`,
    "",
    table(
      ["#", "Soort", "Overlap", "Product A", "Product B"],
      near.pairs.map((m, i) => [String(i + 1), m.kind, nl(m.score, 2), side(m.a), side(m.b)]),
    ),
    "",
    "## 3. Verdachte koppelingen",
    "",
    `Producten met lopende acties bij twee of meer winkels waarvan de prijs per eenheid (zelfde eenheid) meer dan een factor ${SUSPECT_FACTOR} uiteenloopt: ${nl(suspect.length)}.`,
    "",
    suspect.length === 0
      ? "Geen."
      : table(
          ["#", "Product", "Eenheid", "Factor", "Per winkel (goedkoopste)"],
          suspect.slice(0, SUSPECT_LIMIT).map((s, i) => [
            String(i + 1),
            cell(byId.get(s.productId)?.name),
            s.unit,
            nl(s.ratio, 2),
            s.perStore.map((p) => `${store(p.store)} ${euro(p.pricePerUnit)}`).join(" · "),
          ]),
        ),
    suspect.length > SUSPECT_LIMIT ? `\n(De eerste ${SUSPECT_LIMIT} van ${nl(suspect.length)}.)` : "",
    "",
    "## 4. Prijshistorie per winkel",
    "",
    "Weken lopen van maandag tot zondag, Amsterdamse tijd. Een gat is een week tussen het eerste en het laatste punt zonder één punt. `dealKind` wordt pas sinds 13 december 2026 opgeslagen; oudere actiepunten hebben er geen.",
    "",
    table(
      ["Winkel", "Punten", "Eerste", "Laatste", "Actiepunten", "Met dealKind", "Van-prijspunten", "Weken zonder punt"],
      history.map((h) => [
        store(h.store),
        h.points,
        amsterdamDate(h.first),
        amsterdamDate(h.last),
        h.offerPoints,
        `${nl(h.offerWithDeal)} (${pctText(h.dealShare)})`,
        h.regularPoints,
        h.gapWeeks === 0 ? "0" : `${h.gapWeeks}: ${h.gaps.join(", ")}`,
      ]),
    ),
    "",
    "## 5. Productaantallen",
    "",
    table(
      ["", "Totaal", "Zonder merk", "Zonder nameBrand", "Zonder beide", "Geen maat van de winkel", "Geen maat (ook niet in naam)", "Labelnaam"],
      [countsRow("Alle producten", countsAll), countsRow("Met lopende actie", countsCurrent)],
    ),
    "",
    "### Lopende acties zonder verpakkingsgrootte, per winkel",
    "",
    "Per actie die nu loopt (een product met acties bij twee winkels telt bij elke winkel). Meeste gaten eerst.",
    "",
    table(
      ["Winkel", "Lopende acties", "Geen maat van de winkel", "Geen maat (ook niet in naam)", "%"],
      [
        ...sizeGaps.map((r) => [store(r.store), r.offers, r.noStoreSize, r.noSize, pctText(r.noSizePct)]),
        ["Totaal", sizeTotal.offers, sizeTotal.noStoreSize, sizeTotal.noSize, pctText(sizeTotal.pct)],
      ],
    ),
    "",
    "### Dubbele acties",
    "",
    "Lopende acties van één winkel in één folderweek, met dezelfde naam, merk en prijs, op twee of meer producten. Hoort 0 te zijn: een grootte die er in de bron bij komt, mag een actie niet verdubbelen.",
    "",
    duplicates.length === 0
      ? "Geen."
      : table(
          ["Winkel", "Actie (week · naam · merk · prijs)", "Producten"],
          duplicates.slice(0, 50).map((d) => [store(d.store), cell(d.deal.replace(/::/g, " · ")), d.productIds.join(", ")]),
        ),
    "",
    "## 6. Archief: rijen in DealArchive per winkel en week",
    "",
    "Gegroepeerd op de week waarin de scrape de afgelopen actie archiveerde (`archivedAt`).",
    "",
    archive.weeks.length === 0
      ? `Nog geen rijen (totaal 0). Winkels: ${archive.stores.map(store).join(", ")}.`
      : table(
          ["Week", ...archive.stores.map(store), "Totaal"],
          [
            ...archive.weeks.map((w) => [`${w.week}`, ...w.perStore, w.total]),
            ["Totaal", ...archive.perStoreTotal, archive.total],
          ],
        ),
    "",
  ];
  const md = lines.join("\n");

  console.log(md);
  const dir = join(process.cwd(), "logs");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `match-report-${amsterdamDate(now)}.md`);
  writeFileSync(file, md, "utf8");
  console.error(`\nWritten to ${file}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
