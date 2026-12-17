// formatDealLabel (UX-10): one way to write a deal, without changing the deal.
// The texts below are the stores' own, from the offers of 17 December 2026.
// Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatDealLabel } from "./deal-label";
import { parseDeal } from "./deal";
import { translateOfferText } from "./i18n";

const LIVE_TEXTS = [
  // free items
  "1 + 1 Gratis", "1 + 1 GRATIS", "1 + 2 Gratis", "1+1 gratis", "1+1 GRATIS", "1+2 gratis", "2 + 1 GRATIS",
  "2 + 3 Gratis", "2+1 gratis", "2+2 GRATIS", "2+4 gratis", "3+2 gratis", "4+2 GRATIS", "5 + 1 GRATIS", "2e GRATIS",
  // half price
  "2e halve prijs", "2e halve PRIJS", "2e Halve Prijs", "2e HALVE PRIJS", "2E HALVE PRIJS",
  // multi-buy
  "2 voor", "3 voor", "2 VOOR 0.99", "2 voor 1,00", "2 voor 1,49", "2 VOOR 10.00", "2 voor 12,50,-", "2 VOOR 12.50",
  "2 voor 6.00", "2 voor 40,00", "3 VOOR 14.99", "4 VOOR 1.00", "5 VOOR 1.49", "6 STAPELEN VOOR 29.99",
  // percent and amount off
  "10% korting", "10% KORTING", "25% korting", "50% KORTING", "1 EURO KORTING", "1.50 EURO KORTING", "2.50 EURO KORTING",
  "1,00 korting", "4,00 korting",
  // prices
  "vanaf 0,99", "Vanaf 4,99", "voor 0,79", "voor 14,95", "VOOR 1.49", "VOOR 14.97", "100 GRAM VOOR 1.99",
  "1 kilo 1,49", "1.5 liter 1,99", "20-pack 4,99", "500 gram 0,99", "6-pack 6,99", "per 100 gram", "per bak",
  "per fles", "per fles 11,99", "per krat 12,69", "per stuk", "per stuk 0,49", "per kuipje", "per zakje",
  // labels and text the site can't read
  "Op=Op", "BONUS", "NIEUW", "NIEUW Cadeautip!", "Cadeautip!", "Kersttip!", "Feestfavoriet", "GLAZEN FLES",
  "Exclusief bij Gall", "Exclusief bij Gall OP=OP", "Black edition", "Lekker bij kaasplank",
  "1,49 per kilo", "2 voor 12,50,- Nieuwe verpakking", "2e halve prijs Cadeautip!",
];

test("the same deal is written one way", () => {
  const cases: Array<[string, string]> = [
    ["1+1 GRATIS", "1+1 gratis"],
    ["1 + 1 Gratis", "1+1 gratis"],
    ["1+1 gratis", "1+1 gratis"],
    ["5 + 1 GRATIS", "5+1 gratis"],
    ["2e GRATIS", "2e gratis"],
    ["2E HALVE PRIJS", "2e halve prijs"],
    ["2e Halve Prijs", "2e halve prijs"],
    ["2 VOOR 7.99", "2 voor 7,99"],
    ["2 voor 7,99", "2 voor 7,99"],
    ["2 VOOR 10.00", "2 voor 10,00"],
    ["2 voor 12,50,-", "2 voor 12,50"],
    ["2 voor 69,-", "2 voor 69,00"],
    ["2 voor", "2 voor"],
    ["6 STAPELEN VOOR 29.99", "6 stapelen voor 29,99"],
    ["25% KORTING", "25% korting"],
    ["25%", "25%"],
    ["1 EURO KORTING", "€ 1,00 korting"],
    ["1.50 EURO KORTING", "€ 1,50 korting"],
    ["4,00 korting", "€ 4,00 korting"],
    ["VOOR 1.49", "voor 1,49"],
    ["Vanaf 4,99", "vanaf 4,99"],
    ["100 GRAM VOOR 1.99", "100 gram voor 1,99"],
    ["1.5 liter 1,99", "1,5 liter 1,99"],
    ["per stuk 0,49", "per stuk 0,49"],
    ["PER FLES", "per fles"],
  ];
  for (const [store, site] of cases) assert.equal(formatDealLabel(store), site, store);
});

test("labels and unreadable text stay as the store wrote them", () => {
  for (const t of ["Op=Op", "BONUS", "NIEUW", "NIEUW Cadeautip!", "Exclusief bij Gall OP=OP", "Black edition", "1,49 per kilo", "2 voor 12,50,- Nieuwe verpakking"])
    assert.equal(formatDealLabel(t), t);
  assert.equal(formatDealLabel(null), null);
  assert.equal(formatDealLabel(""), "");
});

test("the format never changes the deal: parseDeal reads the same from both", () => {
  for (const t of LIVE_TEXTS)
    for (const sale of [null, 3.99])
      for (const means of ["set", "item"] as const)
        assert.deepEqual(parseDeal(formatDealLabel(t), sale, means), parseDeal(t, sale, means), `${t} at ${sale} (${means})`);
});

test("formatting twice changes nothing", () => {
  for (const t of LIVE_TEXTS) assert.equal(formatDealLabel(formatDealLabel(t)), formatDealLabel(t), t);
});

test("no percentage or saving appears where the store gave none", () => {
  for (const t of LIVE_TEXTS) {
    const out = formatDealLabel(t)!;
    if (!t.includes("%")) assert.ok(!out.includes("%"), `${t} → ${out}`);
    if (!/korting/i.test(t)) assert.ok(!/korting/i.test(out), `${t} → ${out}`);
  }
  // A multi-buy keeps its own words and price only.
  for (const t of ["2 VOOR 3.99", "1+1 GRATIS", "2E HALVE PRIJS", "2e GRATIS"])
    assert.match(formatDealLabel(t)!, /^[\d+]+(e)? ?(voor [\d,]+|gratis|halve prijs)$/, t);
  // A thousands dot is no decimal: "1.000 gram" is not "1,000 gram".
  assert.equal(formatDealLabel("1.000 GRAM 4.99"), "1.000 gram 4,99");
});

test("English still translates the formatted text", () => {
  const en = (t: string) => translateOfferText(formatDealLabel(t), "en");
  assert.equal(en("1 + 1 GRATIS"), "1+1 free");
  assert.equal(en("2 VOOR 3.99"), "2 for 3,99");
  assert.equal(en("25% KORTING"), "25% off");
  assert.equal(en("1.50 EURO KORTING"), "€1,50 off");
  assert.equal(en("4,00 korting"), "€4,00 off");
  assert.equal(en("2E HALVE PRIJS"), "2nd half price");
  assert.equal(en("Op=Op"), "While stocks last");
});
