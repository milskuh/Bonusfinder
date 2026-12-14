// Unit tests for offer-image.ts. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hasImage, offerImages } from "./offer-image";

test("offerImages: the offer's own photo first, then the product's", () => {
  assert.deepEqual(offerImages({ imageUrl: "https://a/own.jpg", product: { imageUrl: "https://a/p.jpg" } }), [
    "https://a/own.jpg",
    "https://a/p.jpg",
  ]);
  assert.deepEqual(offerImages({ imageUrl: "https://a/p.jpg", product: { imageUrl: "https://a/p.jpg" } }), ["https://a/p.jpg"]);
  // Offers scraped before Offer.imageUrl existed carry none.
  assert.deepEqual(offerImages({ product: { imageUrl: "https://a/p.jpg" } }), ["https://a/p.jpg"]);
  assert.deepEqual(offerImages({ imageUrl: null, product: { imageUrl: null } }), []);
});

test("hasImage", () => {
  assert.equal(hasImage({ imageUrl: null, product: { imageUrl: null } }), false);
  assert.equal(hasImage({ imageUrl: "https://a/own.jpg", product: { imageUrl: null } }), true);
});
