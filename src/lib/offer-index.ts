// src/lib/offer-index.ts
// The rows of the "every offer in one list" table on the store and category
// pages (components/seo/offer-index.tsx). The interactive feed renders its first
// 24 offers on the server and loads the rest while you scroll; this list puts
// every current offer of the page in the HTML, so crawlers and AI assistants see
// all of them. Pure and DB-free, so it is unit-tested without a database.
import { dayLabel, endDayNL, euroLabel } from "@/lib/seo";

/** One offer as the list query returns it (Decimals already converted). */
export interface OfferIndexSource {
  id: string;
  productName: string;
  storeName: string;
  offerText: string | null;
  discountPercent: number | null;
  salePrice: number | null;
  originalPrice: number | null;
  validUntil: Date;
}

export interface OfferIndexRow {
  id: string;
  name: string;
  store: string;
  /** The promotion as the store words it ("1+1 GRATIS", "2 VOOR 3.99"), or "25% korting". */
  deal: string | null;
  /** "€ 3,99", or "€ 3,99 (was € 4,99)"; null when the store publishes no price. */
  price: string | null;
  /** Last valid day in Dutch time, "14 december". */
  until: string;
}

/** Footnote stars out, whitespace collapsed: "Alle Lay's chips*" → "Alle Lay's chips". */
export function cleanName(name: string): string {
  return name.replace(/\*+/g, "").replace(/\s+/g, " ").trim();
}

function dealLabel(o: OfferIndexSource): string | null {
  const text = o.offerText?.replace(/\s+/g, " ").trim();
  if (text) return text;
  return o.discountPercent != null && o.discountPercent > 0 ? `${o.discountPercent}% korting` : null;
}

function priceLabel(o: OfferIndexSource): string | null {
  if (o.salePrice == null) return null;
  const sale = euroLabel(o.salePrice);
  return o.originalPrice != null && o.originalPrice > o.salePrice
    ? `${sale} (was ${euroLabel(o.originalPrice)})`
    : sale;
}

/**
 * Display rows, sorted by store and then product name (Dutch collation), so a
 * reader can find an offer by name. A page about one store has one store, so the
 * order is then simply alphabetical.
 */
export function offerIndexRows(offers: OfferIndexSource[]): OfferIndexRow[] {
  const collator = new Intl.Collator("nl", { sensitivity: "base", numeric: true });
  return offers
    .map((o) => ({
      id: o.id,
      name: cleanName(o.productName),
      store: o.storeName,
      deal: dealLabel(o),
      price: priceLabel(o),
      until: dayLabel(endDayNL(o.validUntil)),
    }))
    .filter((r) => r.name.length > 0)
    .sort((a, b) => collator.compare(a.store, b.store) || collator.compare(a.name, b.name) || a.id.localeCompare(b.id));
}
