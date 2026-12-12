import { test } from "node:test";
import assert from "node:assert/strict";
import { completeWord, indexProduct, matchProducts, searchWords } from "./match";

const index = [
  indexProduct({ id: "coke", name: "Coca-Cola", nameEn: null, brand: null }, ["cola", "frisdrank", "soft drink"]),
  indexProduct({ id: "milka", name: "Milka chocoladereep", nameEn: "Chocolate bar", brand: "Milka" }, ["chocoladereep", "chocolade", "snoep"]),
  indexProduct({ id: "rucola", name: "Biologisch PLUS Rucola", nameEn: "Rocket", brand: null }, ["rucola", "bladgroente", "groente"]),
  indexProduct({ id: "pindakaas", name: "Jumbo's pindakaas", nameEn: null, brand: null }, ["pindakaas", "broodbeleg"]),
  indexProduct({ id: "burger", name: "Runderhamburgers", nameEn: null, brand: null }, ["hamburger", "burger"]),
  indexProduct({ id: "tonys", name: "Tony's Filled Repen", nameEn: null, brand: null }, ["chocoladereep", "chocolade"]),
  indexProduct({ id: "cafe", name: "Coca-Cola cafeïnevrij", nameEn: null, brand: null }, null),
  indexProduct({ id: "kaars", name: "Geurkaars", nameEn: null, brand: null }, ["geurkaars", "kaars", "kaarsen"]),
  indexProduct({ id: "gouda", name: "Gouda belegen", nameEn: null, brand: null }, ["goudse kaas", "kaas", "cheese"]),
  indexProduct({ id: "brie", name: "Brie", nameEn: null, brand: null }, ["brie", "kaas", "cheese"]),
];

test("searchWords folds accents, case and apostrophes, and splits on the rest", () => {
  assert.deepEqual(searchWords("Tony's Café-Crème 0.0%"), ["tonys", "cafe", "creme", "0", "0"]);
  assert.deepEqual(searchWords("  "), []);
  assert.deepEqual(searchWords(null), []);
});

test("whole words only: cola does not find chocolade or rucola", () => {
  assert.deepEqual(matchProducts(index, "cola"), { ids: ["coke", "cafe"], mode: "exact" });
});

test("a word inside another word never matches", () => {
  // pindakaas is not kaas.
  assert.deepEqual(matchProducts(index, "kaas").ids, ["gouda", "brie"]);
  // "ham" is a whole word in the catalogue (ham that isn't on offer this week):
  // a finished word, so it isn't widened to "hamburger".
  const catalogue = new Set(["ham", "kaas"]);
  assert.deepEqual(matchProducts(index, "ham", (w) => catalogue.has(w)), { ids: [], mode: "none" });
  // Only a word the catalogue doesn't know at all is treated as half-typed.
  assert.deepEqual(matchProducts(index, "ham"), { ids: ["burger"], mode: "prefix", completion: "hamburger" });
});

test("search terms find products whose name doesn't say it", () => {
  assert.deepEqual(matchProducts(index, "frisdrank").ids, ["coke"]);
  assert.deepEqual(matchProducts(index, "snoep").ids, ["milka"]);
});

test("every word must match; multi-word terms count word by word", () => {
  assert.deepEqual(matchProducts(index, "coca cola").ids, ["coke", "cafe"]);
  assert.deepEqual(matchProducts(index, "soft drink").ids, ["coke"]);
  assert.deepEqual(matchProducts(index, "cola chocolade").ids, []);
});

test("apostrophes and accents don't matter", () => {
  assert.deepEqual(matchProducts(index, "tonys").ids, ["tonys"]);
  assert.deepEqual(matchProducts(index, "TONY'S").ids, ["tonys"]);
  assert.deepEqual(matchProducts(index, "cafeinevrij").ids, ["cafe"]);
});

test("the last word may be a prefix, only when nothing matches whole and it has 3+ letters", () => {
  // chocolade and chocoladereep are on 2 products each: the shorter word wins.
  assert.deepEqual(matchProducts(index, "choc"), { ids: ["milka", "tonys"], mode: "prefix", completion: "chocolade" });
  assert.deepEqual(matchProducts(index, "ch"), { ids: [], mode: "none" });
  // "burger" matches whole, so the prefix rule doesn't add anything.
  assert.deepEqual(matchProducts(index, "burger"), { ids: ["burger"], mode: "exact" });
  // Earlier words never match as a prefix.
  assert.deepEqual(matchProducts(index, "choc snoep").ids, []);
});

test("an unfinished word completes to the most common word only", () => {
  // kaas is on 2 products, kaars and kaarsen on 1: "kaa" means kaas.
  assert.deepEqual(matchProducts(index, "kaa"), { ids: ["gouda", "brie"], mode: "prefix", completion: "kaas" });
  assert.deepEqual(matchProducts(index, "kaar"), { ids: ["kaars"], mode: "prefix", completion: "kaars" });
  assert.equal(completeWord(index, "zzz"), null);
});

test("a product without terms is still found by its name", () => {
  assert.deepEqual(matchProducts(index, "cafeïnevrij").ids, ["cafe"]);
});

test("a query with no letters or digits finds nothing", () => {
  assert.deepEqual(matchProducts(index, "&!?"), { ids: [], mode: "none" });
});
