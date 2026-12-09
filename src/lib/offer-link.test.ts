import { test } from "node:test";
import assert from "node:assert/strict";
import { offerHref } from "./offer-link";

const offer = (slug: string, url: string | null, productUrl: string | null) => ({
  url, supermarket: { slug }, product: { url: productUrl },
});

test("offerHref: the offer's own link wins over the shared product link", () => {
  assert.equal(offerHref(offer("lidl", "https://www.lidl.nl/p/a", "https://www.plus.nl/b")), "https://www.lidl.nl/p/a");
});

test("offerHref: without its own link, the product link is used only if it is the offer's store", () => {
  assert.equal(offerHref(offer("plus", null, "https://www.plus.nl/aanbiedingen/x")), "https://www.plus.nl/aanbiedingen/x");
  assert.equal(offerHref(offer("hoogvliet", null, "https://www.hoogvliet.com/x")), "https://www.hoogvliet.com/x");
  // DekaMarkt sends no links: another store's leftover link is not shown.
  assert.equal(offerHref(offer("dekamarkt", null, "https://www.jumbo.com/x")), null);
  assert.equal(offerHref(offer("ah", null, null)), null);
  // A look-alike domain is not the store's.
  assert.equal(offerHref(offer("ah", null, "https://notah.nl/x")), null);
});

test("offerHref: non-http links are dropped", () => {
  assert.equal(offerHref(offer("lidl", "javascript:alert(1)", null)), null);
  assert.equal(offerHref(offer("lidl", null, "javascript:alert(1)")), null);
});
