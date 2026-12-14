// src/lib/offer-image.ts
// Which photos a deal's card may show, best first.
//
// The offer's own photo (Offer.imageUrl, checked when it was scraped; see
// src/scrapers/image-check.ts), then the product's (Product.imageUrl: the last
// working photo any store sent for it). The card tries them in turn, so a photo
// that dies after the scrape still falls back before the placeholder shows.
import type { OfferListItem } from "@/hooks/use-offers";

type WithImages = Pick<OfferListItem, "imageUrl"> & { product: Pick<OfferListItem["product"], "imageUrl"> };

/** The deal's photo links, best first, without blanks or repeats. */
export function offerImages(offer: WithImages): string[] {
  return [...new Set([offer.imageUrl, offer.product.imageUrl].filter((u): u is string => !!u))];
}

/** Whether a deal has any photo to show (the top-deals strip skips those without). */
export function hasImage(offer: WithImages): boolean {
  return offerImages(offer).length > 0;
}
