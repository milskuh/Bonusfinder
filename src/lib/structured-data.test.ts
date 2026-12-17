import { test } from "node:test";
import assert from "node:assert/strict";
import type { OfferListItem } from "@/hooks/use-offers";
import { offerListLd } from "./structured-data";

function offer(over: { salePrice?: string | null; imageUrl?: string | null; productImageUrl?: string | null; name?: string }): OfferListItem {
  return {
    id: "o1",
    productId: "p1",
    supermarketId: "s1",
    salePrice: over.salePrice === undefined ? "1.99" : over.salePrice,
    originalPrice: "2.99",
    discountPercent: 33,
    offerText: null,
    pricePerUnit: null,
    pricePerUnitOf: null,
    validFrom: "2026-12-15T00:00:00.000Z",
    validUntil: "2026-12-21T00:00:00.000Z",
    createdAt: "2026-12-15T00:00:00.000Z",
    isBestDeal: false,
    imageUrl: over.imageUrl ?? null,
    supermarket: { slug: "hoogvliet", name: "Hoogvliet", logoUrl: null },
    product: {
      id: "p1",
      name: over.name ?? "Kaasfondue",
      nameEn: null,
      brand: null,
      imageUrl: over.productImageUrl ?? null,
      url: null,
      category: "KAAS",
      subcategory: null,
      contentAmount: null,
      contentUnit: null,
    },
  };
}

function items(offers: OfferListItem[]) {
  const ld = offerListLd({ name: "Kaas", description: "Kaas", path: "/kaas", offers }) as {
    mainEntity: { numberOfItems: number; itemListElement: Array<Record<string, unknown>> };
  };
  return ld.mainEntity;
}

test("a priced offer with an https photo is a Product with an image", () => {
  const list = items([offer({ imageUrl: "https://example.com/a.jpg" })]);
  const item = list.itemListElement[0].item as Record<string, unknown>;
  assert.equal(item["@type"], "Product");
  assert.equal(item.image, "https://example.com/a.jpg");
});

test("the product's photo is used when the offer has none of its own", () => {
  const list = items([offer({ productImageUrl: "https://example.com/p.jpg" })]);
  const item = list.itemListElement[0].item as Record<string, unknown>;
  assert.equal(item.image, "https://example.com/p.jpg");
});

test("an offer without a photo is listed by name, not as a Product without image", () => {
  const list = items([offer({ name: "Leen s trots halfje" })]);
  const el = list.itemListElement[0];
  assert.equal(el.item, undefined);
  assert.equal(el.name, "Leen s trots halfje");
  assert.equal(el.url, "https://checkdebonus.nl/kaas");
});

test("a photo that isn't https doesn't make a Product", () => {
  const list = items([offer({ imageUrl: "http://example.com/a.jpg" })]);
  assert.equal(list.itemListElement[0].item, undefined);
});

test("every Product in the list has an image, and every card is still counted", () => {
  const list = items([
    offer({ imageUrl: "https://example.com/a.jpg" }),
    offer({}),
    offer({ salePrice: null, imageUrl: "https://example.com/b.jpg" }),
  ]);
  assert.equal(list.numberOfItems, 3);
  assert.deepEqual(
    list.itemListElement.map((e, i) => [e.position, i + 1]),
    [[1, 1], [2, 2], [3, 3]],
  );
  for (const e of list.itemListElement) {
    const item = e.item as Record<string, unknown> | undefined;
    if (item) assert.ok(typeof item.image === "string" && item.image.startsWith("https://"));
  }
});
