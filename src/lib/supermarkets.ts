// src/lib/supermarkets.ts
// Per-supermarket visual identity — a small, typed brand config keyed by
// Supermarket.slug, so an offer card can signal its store at a glance (accent
// bar + logo chip). Modelled on src/lib/categories.ts: a typed config map plus
// a safe accessor with a neutral fallback, so adding a store later is a single
// entry here and an unknown slug never crashes the UI.
//
// Colours live here (the single source of truth per store) rather than as hex
// literals in components. They are close approximations of each chain's brand
// colour — tune against the real logos if needed. `foreground` is chosen to
// stay readable on top of `color`.

export type SupermarketBrand = {
  /** Short uppercase abbreviation, shown when no logo is available. */
  badge: string;
  /** Primary brand colour: the card's accent bar + the store chip background. */
  color: string;
  /** Foreground colour that stays readable on top of `color`. */
  foreground: string;
  /** Light tint of `color`: the plate behind the product photo on an offer card. */
  tint: string;
};

const BRANDS: Record<string, SupermarketBrand> = {
  ah: { badge: "AH", color: "#0071b9", foreground: "#ffffff", tint: "#e3eff8" }, // Albert Heijn blue
  hoogvliet: { badge: "HV", color: "#e2001a", foreground: "#ffffff", tint: "#fce5e5" }, // Hoogvliet red
  jumbo: { badge: "JUMBO", color: "#eeb111", foreground: "#000000", tint: "#fcf2d6" }, // Jumbo yellow (black text)
  aldi: { badge: "ALDI", color: "#00b4dc", foreground: "#ffffff", tint: "#e0f4fa" }, // Aldi blue
  lidl: { badge: "LIDL", color: "#0050aa", foreground: "#ffffff", tint: "#e1eaf6" }, // Lidl blue
  dirk: { badge: "DIRK", color: "#e30613", foreground: "#ffffff", tint: "#fce6e4" }, // Dirk red (site theme colour)
  dekamarkt: { badge: "DEKA", color: "#e6007e", foreground: "#ffffff", tint: "#fbe3f0" }, // DekaMarkt magenta
  gall: { badge: "G&G", color: "#8b1a2b", foreground: "#ffffff", tint: "#f3e6e8" }, // Gall & Gall bordeaux red
  plus: { badge: "PLUS", color: "#7fb539", foreground: "#ffffff", tint: "#ecf4e1" }, // PLUS apple green
  vomar: { badge: "VOMAR", color: "#e2001a", foreground: "#ffffff", tint: "#fce5e5" }, // Vomar red
};

/** Neutral identity for stores not yet in the map (keeps new slugs from crashing). */
const FALLBACK: SupermarketBrand = {
  badge: "",
  color: "#475569", // slate-600 — readable with white foreground
  foreground: "#ffffff",
  tint: "#eeeeea",
};

/**
 * Brand identity for a supermarket slug. Unknown slugs get the neutral fallback
 * with a badge derived from the slug, so a newly added store degrades gracefully
 * until it gets its own entry above.
 */
export function supermarketBrand(slug: string): SupermarketBrand {
  return BRANDS[slug] ?? { ...FALLBACK, badge: slug.slice(0, 2).toUpperCase() };
}

/**
 * Square logo tiles in /public/logos/tiles (one per store, the logo on its own
 * background colour), so every store reads at the same size and shape. Stores
 * without a tile fall back to their regular logo.
 */
const TILES = new Set(["ah", "aldi", "dekamarkt", "dirk", "gall", "hoogvliet", "jumbo", "lidl", "plus"]);

export function supermarketTile(slug: string): string | null {
  return TILES.has(slug) ? `/logos/tiles/${slug}.png` : null;
}
