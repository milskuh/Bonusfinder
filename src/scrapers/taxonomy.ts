// src/scrapers/taxonomy.ts
// Store taxonomy maps: each store's own aisle label → the set of categories a
// product under that label may get (CATEGORIZATION_REDESIGN.md §4.2).
//
// - A label that allows exactly ONE category decides the category on its own
//   (CategorySource.source). Keywords never override it.
// - A label that allows SEVERAL categories limits the choice: the keyword fallback
//   (and, from rollout step 4, the classifier) may only pick from that set. So a
//   keyword can never move a product out of its aisle.
// - UNINFORMATIVE labels are promotions or themes, not aisles ("Kanskoopjes",
//   Aldi's brand trees). They count as no label.
// - A label missing from the table is UNKNOWN: treated as no label, and listed in
//   the scrape log / job summary / db:categories:audit so the table gets extended.
//
// In each set the FIRST category is the aisle's main one. Fix a wrong row here and
// bump TAXONOMY_VERSION: that re-runs every product under the label (§4.5).
import { Category } from "@prisma/client";

/** Bump on any change to the tables below. Part of the classifier cache key. */
export const TAXONOMY_VERSION = 1;

const {
  GROENTE, FRUIT, VLEES, VIS, VEGETARISCH, ZUIVEL, EIEREN, KAAS, BROOD_BANKET, DRANKEN,
  ALCOHOL, ALCOHOLVRIJ, SODA, KOFFIE, PASTA_RIJST, MAALTIJDEN, SNACKS_SNOEP, DIEPVRIES,
  HOUDBAAR, ONTBIJT, DROGISTERIJ, HUISHOUDEN, BABY_KIND, HUISDIER, OVERIG,
} = Category;

/** A promotion or theme group, not an aisle: carries no category information. */
const U = "uninformative" as const;
type Row = readonly Category[] | typeof U;
type Table = Record<string, Row>;

// --- Label normalisation -------------------------------------------------------

/**
 * Normalise a label or one path segment: lower-case, accents stripped, "&" → "en",
 * every other run of punctuation/whitespace → one space. "Vlees(waren), Vis & Vega"
 * → "vlees waren vis en vega". Path separators are handled by the callers.
 */
export function normalizeLabel(label: string): string {
  return label
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " en ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Split a path label into normalised segments ("A/B" or "A > B"). */
function segments(path: string, sep: RegExp): string[] {
  return path.split(sep).map(normalizeLabel).filter(Boolean);
}

// --- Flat-label stores (one aisle label per offer) -----------------------------

const AH: Table = {
  "Groente, aardappelen": [GROENTE, HOUDBAAR, MAALTIJDEN],
  "Fruit, verse sappen": [FRUIT, DRANKEN],
  Vlees: [VLEES, VIS],
  Vleeswaren: [VLEES],
  Vis: [VIS, HOUDBAAR],
  Kaas: [KAAS],
  "Zuivel, eieren": [ZUIVEL, EIEREN],
  Bakkerij: [BROOD_BANKET, SNACKS_SNOEP],
  "Pasta, rijst, wereldkeuken": [PASTA_RIJST, HOUDBAAR],
  "Soepen, sauzen, kruiden, olie": [HOUDBAAR],
  "Maaltijden, salades": [MAALTIJDEN, HOUDBAAR],
  "Borrel, chips, snacks": [SNACKS_SNOEP, MAALTIJDEN, KAAS, VLEES, HOUDBAAR],
  "Koek, snoep, chocolade": [SNACKS_SNOEP, BROOD_BANKET],
  Tussendoortjes: [SNACKS_SNOEP],
  "Ontbijtgranen, beleg": [ONTBIJT, BROOD_BANKET],
  Diepvries: [DIEPVRIES],
  "Frisdrank, sappen, water": [SODA, DRANKEN],
  "Koffie, thee": [KOFFIE, DRANKEN],
  "Bier, wijn, aperitieven": [ALCOHOL, ALCOHOLVRIJ],
  "Vegetarisch, vegan en plantaardig": [VEGETARISCH, ZUIVEL],
  Drogisterij: [DROGISTERIJ],
  Gezondheid: [DROGISTERIJ],
  "Gezondheid en sport": [DROGISTERIJ, SNACKS_SNOEP],
  Huishouden: [HUISHOUDEN],
  "Baby en kind": [BABY_KIND],
  Huisdier: [HUISDIER],
  "Koken, tafelen, vrije tijd": [OVERIG, HUISHOUDEN],
  Glutenvrij: U,
  "AH Voordeelshop": U,
  "Extra online aanbiedingen": U,
};

const DIRK: Table = {
  "Aardappelen, groente & fruit": [GROENTE, FRUIT, HOUDBAAR],
  "Vlees & vis": [VLEES, VIS, VEGETARISCH],
  "Vlees, vis & vega": [VLEES, VIS, VEGETARISCH],
  "Brood, beleg & koek": [BROOD_BANKET, SNACKS_SNOEP, ONTBIJT],
  "Zuivel & kaas": [ZUIVEL, KAAS, EIEREN, HOUDBAAR, SNACKS_SNOEP],
  "Dranken, sap, koffie & thee": [DRANKEN, SODA, KOFFIE, ALCOHOL, ALCOHOLVRIJ, ZUIVEL],
  "Maaltijden, salades & tapas": [MAALTIJDEN, HOUDBAAR, KAAS, VLEES, SNACKS_SNOEP, PASTA_RIJST, BROOD_BANKET],
  Voorraadkast: [HOUDBAAR, PASTA_RIJST],
  Diepvries: [DIEPVRIES],
  "Snacks & snoep": [SNACKS_SNOEP],
  "Kind & drogisterij": [DROGISTERIJ, BABY_KIND],
  "Huishoud & huisdieren": [HUISHOUDEN, HUISDIER],
  "Kanskoopjes voor de kleinste prijsjes": U,
  Kanskoopjes: U,
  Koopjesmarkt: U,
  Weekendverwenners: U, // an older Dirk weekend group, any aisle
};

const DEKAMARKT: Table = {
  "Aardappelen, Groente & Fruit": [GROENTE, FRUIT, HOUDBAAR],
  "Vlees(waren), Vis & Vega": [VLEES, VIS, VEGETARISCH],
  "Vlees, vis & vega": [VLEES, VIS, VEGETARISCH],
  "Brood, Beleg & Koek": [BROOD_BANKET, SNACKS_SNOEP, ONTBIJT],
  "Brood, gebak & koek": [BROOD_BANKET, SNACKS_SNOEP],
  "Zuivel & Kaas": [ZUIVEL, KAAS, EIEREN, HOUDBAAR, SNACKS_SNOEP],
  "Zuivel, kaas & eieren": [ZUIVEL, KAAS, EIEREN],
  Kaas: [KAAS],
  "Dranken, Sap, Koffie & Thee": [DRANKEN, SODA, KOFFIE, ALCOHOL, ALCOHOLVRIJ, ZUIVEL],
  Dranken: [DRANKEN, SODA, ALCOHOLVRIJ],
  "Bier, wijn & gedistilleerd": [ALCOHOL, ALCOHOLVRIJ],
  "Bier, wijn & sterke drank": [ALCOHOL, ALCOHOLVRIJ],
  "Maaltijden, Salades & Tapas": [MAALTIJDEN, HOUDBAAR, KAAS, VLEES, SNACKS_SNOEP, PASTA_RIJST, BROOD_BANKET],
  Voorraadkast: [HOUDBAAR, PASTA_RIJST],
  Diepvries: [DIEPVRIES],
  "Snacks & Snoep": [SNACKS_SNOEP],
  "Snoep, koek & chips": [SNACKS_SNOEP, BROOD_BANKET],
  "Kind & Drogisterij": [DROGISTERIJ, BABY_KIND],
  "Drogisterij & baby": [DROGISTERIJ, BABY_KIND],
  "Huishoud & Huisdieren": [HUISHOUDEN, HUISDIER],
  "Huishoud & dier": [HUISHOUDEN, HUISDIER],
  "Bloemen & Planten": [OVERIG],
  "Extra weekend voordeel": U,
  "Weekend voordeel": U,
  Koopjesmarkt: U,
};

const HOOGVLIET: Table = {
  "Aardappelen, groente, fruit": [GROENTE, FRUIT, HOUDBAAR],
  "Vlees, vis, vegetarisch": [VLEES, VIS, VEGETARISCH],
  "Kaas, vleeswaren, tapas": [KAAS, VLEES, MAALTIJDEN, SNACKS_SNOEP, HOUDBAAR],
  "Verse maaltijden, salades": [MAALTIJDEN, PASTA_RIJST, HOUDBAAR],
  "Zuivel, eieren, boter": [ZUIVEL, EIEREN],
  Bakkerij: [BROOD_BANKET, SNACKS_SNOEP],
  "Ontbijt, broodbeleg": [ONTBIJT, BROOD_BANKET],
  "Frisdrank, sappen": [SODA, DRANKEN],
  "Koffie, thee": [KOFFIE, DRANKEN],
  "Bier, wijn": [ALCOHOL, ALCOHOLVRIJ],
  Slijterij: [ALCOHOL, ALCOHOLVRIJ],
  "Chips, zoutjes, noten": [SNACKS_SNOEP],
  "Koek, snoep, chocolade": [SNACKS_SNOEP, BROOD_BANKET],
  "Pasta, rijst, oliën, wereldkeuken": [PASTA_RIJST, HOUDBAAR],
  "Soepen, conserven, sauzen, kruiden": [HOUDBAAR],
  Diepvries: [DIEPVRIES],
  "Gezondheid, drogisterij": [DROGISTERIJ, DRANKEN, SNACKS_SNOEP],
  "Baby, kind": [BABY_KIND, DROGISTERIJ],
  Huishouden: [HUISHOUDEN],
  Huisdier: [HUISDIER],
  "Bloemen, planten": [OVERIG],
  Voordeelpakkers: U,
  "Alleen online": U,
  "Nieuw bij Hoogvliet": U,
};

const PLUS: Table = {
  "Aardappelen, groente, fruit": [GROENTE, FRUIT, HOUDBAAR],
  "Vlees, kip": [VLEES],
  "Vlees, kip, vis, vega": [VLEES, VIS, VEGETARISCH],
  Vis: [VIS],
  "Vleeswaren, broodsalades": [VLEES, MAALTIJDEN],
  "Vleesvervangers vegetarisch, vegan, plantaardig": [VEGETARISCH, ZUIVEL],
  Kaas: [KAAS],
  "Kaas, vleeswaren, tapas": [KAAS, VLEES, SNACKS_SNOEP],
  "Zuivel, eieren, boter": [ZUIVEL, EIEREN, KOFFIE],
  "Brood, gebak, bakproducten": [BROOD_BANKET, HOUDBAAR],
  "Broodbeleg, ontbijtgranen": [ONTBIJT, BROOD_BANKET],
  "Verse maaltijden, gemak, salades": [MAALTIJDEN, HOUDBAAR, GROENTE],
  "Pasta, rijst, wereldkeukens": [PASTA_RIJST, HOUDBAAR],
  "Sauzen, soepen, conserven, smaakmakers": [HOUDBAAR],
  "Borrel, chips, noten, snacks": [SNACKS_SNOEP, KAAS, VLEES, MAALTIJDEN, HOUDBAAR],
  "Koek, snoep, chocolade, tussendoortjes": [SNACKS_SNOEP, BROOD_BANKET],
  Diepvries: [DIEPVRIES],
  "Frisdrank, siropen, water, sappen": [SODA, DRANKEN],
  "Koffie, thee": [KOFFIE, DRANKEN],
  Bier: [ALCOHOL, ALCOHOLVRIJ],
  "Wijn, aperitieven": [ALCOHOL, ALCOHOLVRIJ],
  Drogisterij: [DROGISTERIJ],
  Gezondheid: [DROGISTERIJ, SNACKS_SNOEP],
  "Baby, kind": [BABY_KIND],
  Huishouden: [HUISHOUDEN, BABY_KIND],
  Huisdier: [HUISDIER],
  "Koken, non-food, service": [OVERIG, HUISHOUDEN],
  "Bloemen, planten": [OVERIG],
  // Earlier PLUS aisle names, kept in case they return.
  "Ontbijtgranen, broodbeleg, tussendoor": [ONTBIJT, BROOD_BANKET, SNACKS_SNOEP],
  "Frisdrank, sappen, koffie, thee": [SODA, DRANKEN, KOFFIE],
  "Wijn, bier, sterke drank": [ALCOHOL, ALCOHOLVRIJ],
  "Pasta, rijst, internationale keuken": [PASTA_RIJST, HOUDBAAR],
  "Soepen, conserven, sauzen, smaakmakers": [HOUDBAAR],
  "Verse kant-en-klaarmaaltijden": [MAALTIJDEN],
  "Snoep, koek, chocolade, chips, noten": [SNACKS_SNOEP, BROOD_BANKET],
  "Baby, drogisterij": [DROGISTERIJ, BABY_KIND],
  "Wonen, bloemen, service": [OVERIG, HUISHOUDEN],
  "Gratis bezorging": U,
};

// --- Path stores (the label is a category path; longest known prefix wins) -----
// Keys are paths with "/" between segments. A sub-path that isn't listed inherits
// its nearest listed parent, so a theme tree marked U stays uninformative below.

const GALL: Table = {
  Alcoholvrij: [ALCOHOLVRIJ],
  Bier: [ALCOHOL, ALCOHOLVRIJ],
  "Bier/Alcoholvrij & alcoholarm bier": [ALCOHOLVRIJ, ALCOHOL],
  Blik: [ALCOHOL, ALCOHOLVRIJ, SODA],
  Mixen: [ALCOHOL, ALCOHOLVRIJ, SODA],
  "Mixen/Frisdrank": [SODA, ALCOHOLVRIJ],
  Wijn: [ALCOHOL, ALCOHOLVRIJ],
  Mousserend: [ALCOHOL, ALCOHOLVRIJ],
  "Cognac & Brandy": [ALCOHOL],
  "Jenever, Bitter & Vieux": [ALCOHOL],
  Likeuren: [ALCOHOL],
  "Port en sherry": [ALCOHOL],
  Whisky: [ALCOHOL],
  // D2: glassware and bar accessories are Overig.
  "Overig/Glaswerk": [OVERIG],
  "Overig/Accessoires": [OVERIG],
};

const LIDL: Table = {
  Bakkerij: [BROOD_BANKET, SNACKS_SNOEP],
  "Bakkerij/Vers brood": [BROOD_BANKET],
  "Bakkerij/Zoet gebak": [BROOD_BANKET],
  "Bakkerij/Broodjes & klein gebak": [BROOD_BANKET],
  "Bloemen & planten": [OVERIG],
  "Diepvriesvoeding (Diepvriesvoeding)": [DIEPVRIES],
  Dierbenodigdheden: [HUISDIER],
  "Groenten & fruit": [GROENTE, FRUIT],
  "Groenten & fruit/Fruit": [FRUIT],
  "Groenten & fruit/Groenten": [GROENTE],
  Huishouding: [HUISHOUDEN],
  "Kaas, zuivelproducten & eieren": [ZUIVEL, KAAS, EIEREN],
  "Kaas, zuivelproducten & eieren/Kaas": [KAAS],
  "Kaas, zuivelproducten & eieren/Melk & room": [ZUIVEL],
  "Kaas, zuivelproducten & eieren/Eieren": [EIEREN],
  "Koffie, thee & cacao": [KOFFIE, DRANKEN],
  "Snoep & snacks": [SNACKS_SNOEP],
  "Snoep & snacks/Koekjes & gebak": [SNACKS_SNOEP, BROOD_BANKET],
  "Vis & zeevruchten": [VIS],
  "Vlees & gevogelte": [VLEES],
  Voedselvoorraad: [HOUDBAAR, PASTA_RIJST, ONTBIJT],
  "Voedselvoorraad/Vlees- en visconserven": [HOUDBAAR],
  "Keuken & Huishouden": [HUISHOUDEN, OVERIG],
  "Keuken & Huishouden/Huishoudelijke reiniging": [HUISHOUDEN],
  "Wijn, bier en sterke drank": [ALCOHOL, ALCOHOLVRIJ],
  "Wonen & Inrichting": [OVERIG, HUISHOUDEN],
};

const ALDI: Table = {
  "Aardappels, groente en fruit": [GROENTE, FRUIT],
  "Aardappels, groente en fruit/Aardappelen": [GROENTE],
  "Aardappels, groente en fruit/Fruit": [FRUIT],
  "Aardappels, groente en fruit/Groenten": [GROENTE],
  "Borrelhapjes": [SNACKS_SNOEP, KAAS, VLEES, HOUDBAAR],
  "Borrelhapjes/Kaas": [KAAS],
  "Borrelhapjes/Vleeswaren": [VLEES],
  "Brood, bakkerij en bakken": [BROOD_BANKET, HOUDBAAR],
  "Brood, bakkerij en bakken/Dagvers brood": [BROOD_BANKET],
  Diepvries: [DIEPVRIES],
  "Kaas en vleeswaren": [KAAS, VLEES],
  "Kaas en vleeswaren/Kaas": [KAAS],
  "Kaas en vleeswaren/Vleeswaren": [VLEES],
  "Maaltijden en salades": [MAALTIJDEN, HOUDBAAR],
  "Maaltijden en salades/Kant-en-klare maaltijden": [MAALTIJDEN],
  "Maaltijden en salades/Salades": [MAALTIJDEN],
  "Snoep, koek en chocolade": [SNACKS_SNOEP, BROOD_BANKET],
  "Snoep, koek en chocolade/Chocolade": [SNACKS_SNOEP],
  "Thee en koffie": [KOFFIE, DRANKEN],
  "Thee en koffie/Thee": [DRANKEN],
  "Thee en koffie/Koffie": [KOFFIE],
  "Vlees, vis en vega": [VLEES, VIS, VEGETARISCH],
  "Vlees, vis en vega/Kip": [VLEES],
  "Vlees, vis en vega/Rundvlees": [VLEES],
  "Vlees, vis en vega/Varkensvlees": [VLEES],
  "Vlees, vis en vega/Vis": [VIS],
  "Vlees, vis en vega/Vegetarisch en vegan": [VEGETARISCH],
  "Zuivel, eieren en boter": [ZUIVEL, EIEREN],
  "Zuivel, eieren en boter/Houdbare zuivel": [ZUIVEL],
  "Zuivel, eieren en boter/Plantaardige zuivel": [ZUIVEL],
  "Zuivel, eieren en boter/Toetjes en desserts": [ZUIVEL],
  // Themes and brand trees, not aisles.
  "ALDI merken": U,
  "Speciaal assortiment": U,
  Winnaarsproducten: U,
  Paasassortiment: U,
  Feestassortiment: U,
  "Feestassortiment/Feestelijke chocolade en koek": [SNACKS_SNOEP, BROOD_BANKET],
  "Feestassortiment/Kerstverlichting en versiering": [OVERIG, HUISHOUDEN],
};

// --- Lookup -------------------------------------------------------------------

type StoreSpec = {
  table: Table;
  /** How a raw label splits into paths, and each path into segments. */
  paths: (raw: string) => string[][];
};

const flat = (raw: string) => [[normalizeLabel(raw)]];
const slashPath = (raw: string) => [segments(raw, /\//)];

/** Lidl's paths start with fixed "world" segments; drop the food world's prefix. */
const LIDL_PREFIX = ["werelden van nood", "eten en dichtbij voedsel"];
function lidlPaths(raw: string): string[][] {
  let segs = segments(raw, /\//);
  for (const p of LIDL_PREFIX) if (segs[0] === p) segs = segs.slice(1);
  return [segs];
}

/** Aldi sends several "A > B" paths, joined with " | " by the scraper. */
const aldiPaths = (raw: string) => raw.split(" | ").map((p) => segments(p, />/));

const STORES: Record<string, StoreSpec> = {
  ah: { table: AH, paths: flat },
  dirk: { table: DIRK, paths: flat },
  dekamarkt: { table: DEKAMARKT, paths: flat },
  hoogvliet: { table: HOOGVLIET, paths: flat },
  plus: { table: PLUS, paths: flat },
  gall: { table: GALL, paths: slashPath },
  lidl: { table: LIDL, paths: lidlPaths },
  aldi: { table: ALDI, paths: aldiPaths },
};

/** The tables with normalised keys ("a/b" paths), built once. */
const NORMALISED: Record<string, Map<string, Row>> = Object.fromEntries(
  Object.entries(STORES).map(([store, spec]) => {
    const map = new Map<string, Row>();
    for (const [k, v] of Object.entries(spec.table)) {
      const key = segments(k, /\//).join("/");
      // Two spellings of one label must not silently overwrite each other.
      if (map.has(key)) throw new Error(`taxonomy.ts: ${store} lists "${key}" twice`);
      map.set(key, v);
    }
    return [store, map];
  }),
);

/** What a store's label tells us about a product's category. */
export type LabelVerdict =
  | { kind: "none" } // the store sent no label
  | { kind: "uninformative"; label: string }
  | { kind: "unknown"; label: string } // not in the table: report it
  | { kind: "mapped"; label: string; allowed: readonly Category[]; conflict: boolean };

/** Resolve one path against a store table: longest listed prefix, or undefined. */
function lookupPath(map: Map<string, Row>, segs: string[]): Row | undefined {
  for (let n = segs.length; n > 0; n--) {
    const row = map.get(segs.slice(0, n).join("/"));
    if (row) return row;
  }
  return undefined;
}

/** Intersect sets, keeping the first set's order; null when the result is empty. */
function intersect(sets: (readonly Category[])[]): Category[] | null {
  const [first, ...rest] = sets;
  const out = first.filter((c) => rest.every((s) => s.includes(c)));
  return out.length ? out : null;
}

/** Union of sets in first-seen order. */
function union(sets: (readonly Category[])[]): Category[] {
  return [...new Set(sets.flat())];
}

/**
 * Look a store's raw label up in its taxonomy table. A label holding several paths
 * (Aldi) combines the informative ones: the intersection of their sets, or the
 * union when they don't overlap (then `conflict` is set).
 */
export function labelVerdict(store: string, rawLabel: string | null | undefined): LabelVerdict {
  const label = rawLabel?.trim();
  if (!label) return { kind: "none" };
  const spec = STORES[store];
  const map = NORMALISED[store];
  if (!spec || !map) return { kind: "unknown", label };

  const rows = spec.paths(label).filter((s) => s.length).map((s) => lookupPath(map, s));
  const sets = rows.filter((r): r is readonly Category[] => Array.isArray(r));
  if (sets.length) {
    const both = intersect(sets);
    return { kind: "mapped", label, allowed: both ?? union(sets), conflict: both == null };
  }
  // A path we don't know is reported even when another path is a theme tree.
  if (rows.some((r) => r === undefined)) return { kind: "unknown", label };
  return { kind: "uninformative", label };
}

/** Every store that has a taxonomy table. */
export const MAPPED_STORES = Object.keys(STORES);
