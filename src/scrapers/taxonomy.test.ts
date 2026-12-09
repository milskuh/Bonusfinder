// Unit tests for the store taxonomy maps and the category decision. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Category, CategorySource } from "@prisma/client";
import { labelVerdict, normalizeLabel } from "./taxonomy";
import { decideCategory } from "./decide";

const allowed = (store: string, label: string | null) => {
  const v = labelVerdict(store, label);
  return v.kind === "mapped" ? v.allowed : v.kind;
};

// --- normalizeLabel -----------------------------------------------------------

test("normalizeLabel ignores case, accents, '&' vs 'en' and punctuation", () => {
  assert.equal(normalizeLabel("Vlees(waren), Vis & Vega"), "vlees waren vis en vega");
  assert.equal(normalizeLabel("Pasta, rijst, oliën, wereldkeuken"), normalizeLabel("pasta rijst olien  wereldkeuken"));
  assert.equal(normalizeLabel("ZUIVEL & KAAS"), normalizeLabel("Zuivel en kaas"));
});

// --- labelVerdict: flat labels -------------------------------------------------

test("a single-category aisle maps to one category; spelling variants still match", () => {
  assert.deepEqual(allowed("ah", "Diepvries"), [Category.DIEPVRIES]);
  assert.deepEqual(allowed("hoogvliet", "Pasta, rijst, olien, wereldkeuken"), [Category.PASTA_RIJST, Category.HOUDBAAR]);
  assert.deepEqual(allowed("dekamarkt", "zuivel en kaas"), allowed("dekamarkt", "Zuivel & Kaas"));
});

test("a mixed aisle allows a set, main category first", () => {
  assert.deepEqual(allowed("dirk", "Aardappelen, groente & fruit"), [Category.GROENTE, Category.FRUIT, Category.HOUDBAAR]);
  assert.deepEqual(allowed("plus", "Vlees, kip, vis, vega"), [Category.VLEES, Category.VIS, Category.VEGETARISCH]);
});

test("promotion groups are uninformative; unlisted labels are unknown; no label is none", () => {
  assert.equal(allowed("dirk", "Kanskoopjes voor de kleinste prijsjes"), "uninformative");
  assert.equal(allowed("dekamarkt", "Extra weekend voordeel"), "uninformative");
  assert.equal(allowed("ah", "Nieuw: Kerstbrunch"), "unknown");
  assert.equal(allowed("ah", null), "none");
  assert.equal(allowed("ah", "  "), "none");
  assert.equal(allowed("jumbo", "Week"), "unknown"); // no table for Jumbo
});

// --- labelVerdict: path labels ------------------------------------------------

test("Lidl: the food-world prefix is dropped and the longest listed path wins", () => {
  const p = "Werelden van nood/Eten en dichtbij voedsel/";
  assert.deepEqual(allowed("lidl", `${p}Bakkerij/Zoet gebak`), [Category.BROOD_BANKET]);
  assert.deepEqual(allowed("lidl", `${p}Huishouding/Toiletpapier`), [Category.HUISHOUDEN]);
  assert.deepEqual(allowed("lidl", `${p}Bloemen & planten/Bloemen & planten`), [Category.OVERIG]);
  // A sub-path we don't list inherits its parent.
  assert.deepEqual(allowed("lidl", `${p}Snoep & snacks/Hartige hapjes`), [Category.SNACKS_SNOEP]);
  // Other "worlds" keep their own first segment.
  assert.deepEqual(allowed("lidl", "Werelden van nood/Wijn, bier en sterke drank/Bier & Cider"), [Category.ALCOHOL, Category.ALCOHOLVRIJ]);
});

test("Gall: glassware is Overig (D2), the alcohol-free aisle is Alcoholvrij", () => {
  assert.deepEqual(allowed("gall", "Overig/Glaswerk"), [Category.OVERIG]);
  assert.deepEqual(allowed("gall", "Alcoholvrij/Alcoholvrij mousserend"), [Category.ALCOHOLVRIJ]);
  assert.deepEqual(allowed("gall", "Whisky/Mild & zacht"), [Category.ALCOHOL]);
  assert.equal(allowed("gall", "Cadeaus/Geschenkverpakking"), "unknown");
});

test("Aldi: brand trees are uninformative; several paths combine by intersection", () => {
  assert.equal(allowed("aldi", "ALDI merken > My Vay"), "uninformative");
  assert.deepEqual(allowed("aldi", "Kaas en vleeswaren > Kaas | ALDI merken > Molenland"), [Category.KAAS]);
  assert.deepEqual(
    allowed("aldi", "Vlees, vis en vega > Vegetarisch en vegan | ALDI merken > My Vay"),
    [Category.VEGETARISCH],
  );
  // Fruit and Groenten don't overlap → the union, flagged as a conflict.
  const v = labelVerdict("aldi", "Aardappels, groente en fruit > Fruit | Aardappels, groente en fruit > Groenten");
  assert.equal(v.kind, "mapped");
  assert.ok(v.kind === "mapped" && v.conflict);
  assert.deepEqual(v.kind === "mapped" && v.allowed, [Category.FRUIT, Category.GROENTE]);
  // An unknown path is reported even next to a brand tree.
  assert.equal(allowed("aldi", "Nieuwe afdeling > Iets | ALDI merken > Milsani"), "unknown");
});

// --- decideCategory -----------------------------------------------------------

test("a single-category label decides on its own (source), whatever the name says", () => {
  const d = decideCategory({ store: "lidl", name: "Wortels", storeCategory: "Werelden van nood/Eten en dichtbij voedsel/Dierbenodigdheden/Kattenvoer" });
  assert.equal(d.category, Category.HUISDIER); // the store wins (D3); a manual pin fixes Lidl's mistake
  assert.equal(d.categorySource, CategorySource.source);
});

test("keywords choose within a mixed aisle and can't leave it", () => {
  const veg = decideCategory({ store: "plus", name: "PLUS Blauwe bessen", storeCategory: "Aardappelen, groente, fruit" });
  assert.equal(veg.category, Category.FRUIT);
  assert.equal(veg.categorySource, CategorySource.rule);
  // The "vlees" inside the label "Kaas, vleeswaren, tapas" is never keyword text.
  const cheese = decideCategory({ store: "hoogvliet", name: "Beemster verse kaasplakken", storeCategory: "Kaas, vleeswaren, tapas" });
  assert.equal(cheese.category, Category.KAAS);
});

test("a mixed aisle with no keyword match falls back to its main category", () => {
  const d = decideCategory({ store: "dirk", name: "Onbekend artikel", storeCategory: "Vlees & vis" });
  assert.equal(d.category, Category.VLEES);
  assert.equal(d.categorySource, CategorySource.rule);
  // The spec's literal variant (OVERIG) stays available to the eval.
  assert.equal(decideCategory({ store: "dirk", name: "Onbekend artikel", storeCategory: "Vlees & vis" }, "overig").category, Category.OVERIG);
});

test("no usable label → keywords over every category, else OVERIG", () => {
  assert.equal(decideCategory({ store: "jumbo", name: "Verse zalmfilet", storeCategory: null }).category, Category.VIS);
  assert.equal(decideCategory({ store: "aldi", name: "Onbekend artikel", storeCategory: "ALDI merken > X" }).category, Category.OVERIG);
  // Unknown labels behave like no label (and are reported by the scrape run).
  assert.equal(decideCategory({ store: "ah", name: "Onbekend artikel", storeCategory: "Nieuwe sectie" }).category, Category.OVERIG);
});

test("alcohol-free versions get their own category; low-alcohol stays Alcohol", () => {
  const aisle = "Bier, wijn, aperitieven";
  assert.equal(decideCategory({ store: "ah", name: "Heineken 0.0", storeCategory: aisle }).category, Category.ALCOHOLVRIJ);
  assert.equal(decideCategory({ store: "ah", name: "Alle alcoholvrije wijnen", storeCategory: aisle }).category, Category.ALCOHOLVRIJ);
  assert.equal(decideCategory({ store: "ah", name: "Amstel Radler alcoholarm", storeCategory: aisle }).category, Category.ALCOHOL);
});
