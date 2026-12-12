// Unit tests for the search's SQL pieces (query.ts). Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupByScore, lexeme, matchSql, mayComplete, prefixTsQuery, queryWords, scoreSql, sliceRegions, wordsTsQuery } from "./query";

test("query words are folded like the index", () => {
  assert.deepEqual(queryWords("Tony's Chocolade"), ["tonys", "chocolade"]);
  assert.deepEqual(queryWords("Cafeïne-vrij"), ["cafeine", "vrij"]);
  assert.deepEqual(queryWords("m&m's"), ["m", "ms"]);
  assert.deepEqual(queryWords("&|!()"), []);
});

test("whole words become quoted tsquery operands joined by AND", () => {
  assert.equal(wordsTsQuery(["coca", "cola"]), "'coca' & 'cola'");
  assert.equal(prefixTsQuery(["rode"], "wij"), "'rode' & 'wij':*");
  assert.equal(prefixTsQuery([], "kaa"), "'kaa':*");
});

test("anything that isn't a folded word is refused, never put in a tsquery", () => {
  assert.throws(() => lexeme("cola'"));
  assert.throws(() => lexeme("a & b"));
  assert.throws(() => lexeme(""));
  assert.equal(lexeme("0"), "'0'");
});

test("matching binds the tsquery as a parameter on the 'simple' config", () => {
  const sql = matchSql(["cola"]);
  assert.match(sql.sql, /^p\."searchWords" @@ to_tsquery\('simple', \?\)$/);
  assert.deepEqual(sql.values, ["'cola'"]);
});

test("the score adds 3 / 2 / 1 per word for terms / name / brand", () => {
  const sql = scoreSql(["coca", "cola"]);
  assert.deepEqual(sql.values, ["'coca':A", "'coca':B", "'cola':A", "'cola':B"]);
  assert.equal((sql.sql.match(/THEN 3/g) ?? []).length, 2);
  assert.equal((sql.sql.match(/THEN 2 ELSE 1/g) ?? []).length, 2);
  assert.match(sql.sql, /END\) \+ \(CASE/);
});

test("only a last word of 3 or more letters may be completed", () => {
  assert.equal(mayComplete(["kaa"]), true);
  assert.equal(mayComplete(["rode", "wi"]), false);
  assert.equal(mayComplete(["ei"]), false);
  assert.equal(mayComplete([]), false);
});

test("hits group by score, best first, keeping hit order within a score", () => {
  const groups = groupByScore([
    { id: "a", score: 3 },
    { id: "b", score: 2 },
    { id: "c", score: 3 },
    { id: "d", score: 1 },
  ]);
  assert.deepEqual(groups, [["a", "c"], ["b"], ["d"]]);
  assert.deepEqual(groupByScore([]), []);
});

test("a page is cut across consecutive regions", () => {
  // Regions of 5, 0, 3 and 10 rows; pages of 4.
  const sizes = [5, 0, 3, 10];
  assert.deepEqual(sliceRegions(sizes, 0, 4), [{ region: 0, skip: 0, take: 4 }]);
  assert.deepEqual(sliceRegions(sizes, 4, 4), [
    { region: 0, skip: 4, take: 1 },
    { region: 2, skip: 0, take: 3 },
  ]);
  assert.deepEqual(sliceRegions(sizes, 8, 4), [{ region: 3, skip: 0, take: 4 }]);
  assert.deepEqual(sliceRegions(sizes, 16, 4), [{ region: 3, skip: 8, take: 2 }]);
  assert.deepEqual(sliceRegions(sizes, 40, 4), []);
});

test("two regions slice exactly as the feed's food-first split did", () => {
  // The old code: foodSkip = min(skip, food), foodTake = max(0, min(take, food - skip)),
  // nonFoodSkip = max(0, skip - food), nonFoodTake = take - foodTake.
  for (const food of [0, 3, 24, 25]) {
    for (const skip of [0, 12, 24, 48]) {
      const take = 24;
      const total = food + 30;
      const foodTake = Math.max(0, Math.min(take, food - skip));
      const old = [
        foodTake > 0 ? { region: 0, skip: Math.min(skip, food), take: foodTake } : null,
        take - foodTake > 0 && Math.max(0, skip - food) < total - food
          ? { region: 1, skip: Math.max(0, skip - food), take: Math.min(take - foodTake, total - food - Math.max(0, skip - food)) }
          : null,
      ].filter(Boolean);
      assert.deepEqual(sliceRegions([food, total - food], skip, take), old, `food ${food}, skip ${skip}`);
    }
  }
});
