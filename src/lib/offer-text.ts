// src/lib/offer-text.ts
// Turns raw offer data (product names and promo labels as the stores publish
// them) into words that read well in a sentence: the FAQ answers on the store
// and category pages. Pure and DB-free.
import { euroLabel } from "@/lib/seo";

/**
 * True when a "product name" is really a promo label, not a product: no
 * lower-case letter at all ("OP=OP SINT", "BONUS"), or an Op=Op tag. A sentence
 * like "OP=OP SINT voor € 0,80" means nothing on its own, so such offers are
 * skipped in running text.
 */
export function isLabelName(name: string): boolean {
  const t = name.trim();
  if (!t) return true;
  if (/\bop\s*=\s*op\b/i.test(t)) return true;
  return !/\p{Ll}/u.test(t);
}

/**
 * A product name for running text: footnote stars removed, and a leading
 * "Alle" lower-cased. "Alle <Brand>" (every word capitalised) becomes "alle
 * producten van <Brand>"; "Alle HEMA kaarsen of geurkaarsen" stays "alle HEMA
 * kaarsen of geurkaarsen".
 */
export function productPhrase(name: string): string {
  const t = name.replace(/\*+/g, "").replace(/\s+/g, " ").trim();
  const m = /^alle\s+(.+)$/i.exec(t);
  if (!m) return t;
  const rest = m[1];
  const allCapitalised = rest.split(" ").every((w) => /^[\p{Lu}\d]/u.test(w) || w === "&");
  return allCapitalised ? `alle producten van ${rest}` : `alle ${rest}`;
}

/** "3.99", "3,99", "69,-" → 3.99 / 69; null when it isn't a price. */
function parsePrice(raw: string): number | null {
  const t = raw.replace(/,-$/, "").replace(",", ".");
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * A multi-buy promo ("2 VOOR 3.99", "2 voor 69,-") as count and bundle price;
 * null for any other label. For such an offer the sale price is the price of
 * the bundle, and a sentence has to say so.
 */
export function parseMultiBuy(offerText: string | null | undefined): { count: number; price: number } | null {
  if (!offerText) return null;
  const m = /^\s*(\d+)\s*voor\s*€?\s*(\d+(?:[.,]\d{1,2}|,-)?)\s*$/i.exec(offerText);
  if (!m) return null;
  const count = Number(m[1]);
  const price = parsePrice(m[2]);
  return price != null && count > 1 ? { count, price } : null;
}

/** "2 voor € 3,99". */
export const multiBuyNl = (m: { count: number; price: number }) => `${m.count} voor ${euroLabel(m.price)}`;
