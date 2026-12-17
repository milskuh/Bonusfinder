// src/lib/deal-label.ts
// One way to write a store's deal text (Offer.offerText) on the site (UX-10).
// The stores write the same deal as "1+1 GRATIS", "1 + 1 Gratis" or "1+1
// gratis", and a price as "2 VOOR 7.99" or "2 voor 7,99". formatDealLabel
// changes only how a deal is written (lower case, spacing, a Dutch decimal
// comma), never what it says: deal-label.test.ts checks on the stores' real
// texts that parseDeal (src/lib/deal.ts) reads the same deal before and after.
// It adds no percentage or saving to anything. Labels that are no deal
// ("NIEUW", "Op=Op", "Cadeautip!", "Exclusief bij Gall") and text it can't
// read stay as the store wrote them. Pure; the English translation
// (translateOfferText in i18n.ts) runs on the result.
import { parseDeal } from "@/lib/deal";

/** A price as the stores write it: "7.99", "7,99", "69,-", "12,50,-", "2". */
const PRICE = "(\\d+(?:[.,]\\d{1,2})?(?:,-)?)";
const WEIGHT = "\\d+(?:[.,]\\d+)?\\s*(?:gram|gr|g|kilo|kg)";

/** "7.99", "69,-", "2" → "7,99", "69,00", "2,00": what the card's prices look like. */
function euros(raw: string): string {
  const n = Number(raw.replace(/,-$/, "").replace(",", "."));
  return n.toFixed(2).replace(".", ",");
}

/** "1.5 liter 1.99" → "1,5 liter 1,99"; "1.000" (a thousands dot) stays. */
const decimalComma = (s: string) => s.replace(/(\d)\.(\d{1,2})(?!\d)/g, "$1,$2");

/**
 * The deal text as the site shows it in Dutch; null for null. Unchanged when it
 * isn't a deal or a price text the site can read.
 */
export function formatDealLabel(text: string | null): string | null {
  if (text == null) return null;
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return text;
  let m: RegExpExecArray | null;

  // "1 + 1 GRATIS" → "1+1 gratis".
  if ((m = /^(\d+)\s*\+\s*(\d+)\s*gratis$/i.exec(t))) return `${m[1]}+${m[2]} gratis`;
  // "2e GRATIS", "2E HALVE PRIJS", "2e Halve Prijs", "Halve prijs" → lower case.
  if (/^\d+\s*(?:e|de)\s+(?:artikel\s+)?(?:gratis|halve\s+prijs)$/i.test(t) || /^halve\s+prijs$/i.test(t)) {
    return t.toLowerCase();
  }
  // "2 VOOR 7.99" → "2 voor 7,99"; "6 STAPELEN VOOR 29.99"; Hoogvliet's bare "2 voor".
  if ((m = new RegExp(`^(\\d+)\\s*(stapelen\\s+)?voor(?:\\s*€?\\s*${PRICE})?$`, "i").exec(t))) {
    return `${m[1]} ${m[2] ? "stapelen " : ""}voor${m[3] ? ` ${euros(m[3])}` : ""}`;
  }
  // "25% KORTING" → "25% korting"; a bare "25%" stays without "korting".
  if ((m = /^(\d+(?:[.,]\d+)?)\s*%\s*(korting)?$/i.exec(t))) {
    return `${m[1].replace(".", ",")}%${m[2] ? " korting" : ""}`;
  }
  // "1 EURO KORTING", "1.50 EURO KORTING", "4,00 korting" → "€ 1,00 korting", …
  if ((m = new RegExp(`^€?\\s*${PRICE}\\s*(?:euro\\s*)?korting$`, "i").exec(t))) {
    return `€ ${euros(m[1])} korting`;
  }
  // "VOOR 1.49" → "voor 1,49"; "Vanaf 4,99" → "vanaf 4,99".
  if ((m = new RegExp(`^(nu\\s+)?voor\\s*€?\\s*${PRICE}$`, "i").exec(t))) {
    return `${m[1] ? "nu " : ""}voor ${euros(m[2])}`;
  }
  if ((m = new RegExp(`^vanaf\\s*€?\\s*${PRICE}?$`, "i").exec(t))) {
    return `vanaf${m[1] ? ` ${euros(m[1])}` : ""}`;
  }
  // "100 GRAM VOOR 1.99" → "100 gram voor 1,99".
  if ((m = new RegExp(`^(${WEIGHT})\\s+voor\\s*€?\\s*${PRICE}$`, "i").exec(t))) {
    return `${decimalComma(m[1].toLowerCase())} voor ${euros(m[2])}`;
  }

  // Other price texts ("per stuk 1,99", "1.5 liter 1,99", "PER FLES"): all
  // capitals lowered, a leading "Per" lowered, and the decimal comma. The words
  // in them can be a store's own ("per Milka reep"), so nothing else changes.
  const kind = parseDeal(t, null).kind;
  if (kind === "price" || kind === "weight_price" || kind === "from_price" || kind === "tiered") {
    const cased = /\p{Ll}/u.test(t) ? t.replace(/^(?:Per|Voor|Vanaf|Nu)\b/, (w) => w.toLowerCase()) : t.toLowerCase();
    return decimalComma(cased);
  }
  return text;
}
