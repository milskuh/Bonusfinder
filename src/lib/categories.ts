// src/lib/categories.ts
// Bilingual display labels + a sensible display order for the Category enum,
// shared by the offers filter UI (and anywhere else a friendly label is needed).
import { Category } from "@prisma/client";
import type { Locale } from "@/lib/i18n";

const CATEGORY_LABELS: Record<Locale, Record<Category, string>> = {
  nl: {
    GROENTE: "Groente",
    FRUIT: "Fruit",
    VLEES: "Vlees",
    VIS: "Vis",
    VEGETARISCH: "Vegetarisch",
    ZUIVEL: "Zuivel",
    EIEREN: "Eieren",
    KAAS: "Kaas",
    BROOD_BANKET: "Brood & banket",
    DRANKEN: "Dranken",
    ALCOHOL: "Alcohol",
    ALCOHOLVRIJ: "Alcoholvrij",
    SODA: "Frisdrank",
    KOFFIE: "Koffie",
    PASTA_RIJST: "Pasta & rijst",
    MAALTIJDEN: "Maaltijden & salades",
    SNACKS_SNOEP: "Snacks & snoep",
    DIEPVRIES: "Diepvries",
    HOUDBAAR: "Houdbaar",
    ONTBIJT: "Ontbijt",
    DROGISTERIJ: "Drogisterij",
    HUISHOUDEN: "Huishouden",
    BABY_KIND: "Baby & kind",
    HUISDIER: "Huisdier",
    OVERIG: "Overig",
  },
  en: {
    GROENTE: "Vegetables",
    FRUIT: "Fruit",
    VLEES: "Meat",
    VIS: "Fish",
    VEGETARISCH: "Vegetarian",
    ZUIVEL: "Dairy",
    EIEREN: "Eggs",
    KAAS: "Cheese",
    BROOD_BANKET: "Bread & bakery",
    DRANKEN: "Drinks",
    ALCOHOL: "Alcohol",
    ALCOHOLVRIJ: "Alcohol-free",
    SODA: "Soft drinks",
    KOFFIE: "Coffee",
    PASTA_RIJST: "Pasta & rice",
    MAALTIJDEN: "Meals & salads",
    SNACKS_SNOEP: "Snacks & sweets",
    DIEPVRIES: "Frozen",
    HOUDBAAR: "Pantry",
    ONTBIJT: "Breakfast",
    DROGISTERIJ: "Drugstore",
    HUISHOUDEN: "Household",
    BABY_KIND: "Baby & kids",
    HUISDIER: "Pets",
    OVERIG: "Other",
  },
};

/** Friendly category label in the given locale. */
export function categoryLabel(category: Category, locale: Locale): string {
  return CATEGORY_LABELS[locale][category] ?? CATEGORY_LABELS.nl[category];
}

/** All selectable categories (unordered — use CATEGORY_ORDER or sortCategoriesByLabel). */
const ALL_CATEGORIES = Object.values(Category) as Category[];

/**
 * Categories sorted alphabetically by their display label in the given locale,
 * so the filter chips read A→Z for whichever language is active. The OVERIG
 * ("Overig" / "Other") catch-all is always pinned last rather than sorted in,
 * since it's a residual bucket, not a real category.
 */
export function sortCategoriesByLabel(locale: Locale): Category[] {
  const sorted = ALL_CATEGORIES.filter((c) => c !== Category.OVERIG).sort(
    (a, b) =>
      categoryLabel(a, locale).localeCompare(categoryLabel(b, locale), locale),
  );
  return [...sorted, Category.OVERIG];
}

/**
 * Default category order for the filter bar (Dutch alphabetical, catch-all last).
 * Prefer sortCategoriesByLabel(locale) in locale-aware UI so the order follows
 * the active language.
 */
export const CATEGORY_ORDER: Category[] = sortCategoriesByLabel("nl");

/**
 * The 24 categories bundled into a handful of shopper-facing groups, so the
 * filter bar shows ~4 group choices (within working-memory limits) and reveals
 * the fine-grained chips only when a group is opened. `labelKey` resolves through
 * the i18n dictionary (catgroup.*). Every Category appears in exactly one group;
 * keep this exhaustive if the enum grows.
 */
export type CategoryGroup = { key: string; labelKey: string; categories: Category[] };

export const CATEGORY_GROUPS: CategoryGroup[] = [
  {
    key: "fresh",
    labelKey: "catgroup.fresh",
    categories: [
      Category.GROENTE,
      Category.FRUIT,
      Category.VLEES,
      Category.VIS,
      Category.VEGETARISCH,
      Category.ZUIVEL,
      Category.EIEREN,
      Category.KAAS,
      Category.BROOD_BANKET,
      Category.MAALTIJDEN,
      Category.DIEPVRIES,
    ],
  },
  {
    key: "pantry",
    labelKey: "catgroup.pantry",
    categories: [
      Category.PASTA_RIJST,
      Category.ONTBIJT,
      Category.KOFFIE,
      Category.SNACKS_SNOEP,
      Category.HOUDBAAR,
    ],
  },
  {
    key: "drinks",
    labelKey: "catgroup.drinks",
    categories: [Category.DRANKEN, Category.SODA, Category.ALCOHOL, Category.ALCOHOLVRIJ],
  },
  {
    key: "nonfood",
    labelKey: "catgroup.nonfood",
    categories: [
      Category.DROGISTERIJ,
      Category.HUISHOUDEN,
      Category.BABY_KIND,
      Category.HUISDIER,
      Category.OVERIG,
    ],
  },
];

/**
 * Food-vs-non-food split, used by the offers feed to push grocery deals to the
 * top of the "newest" sort (shoppers land expecting food/drink, not household or
 * drugstore items). "Non-food" reuses the exact set the filter bar already groups
 * under "nonfood" — drugstore, household, baby & kids, pets, and OVERIG (the
 * uncategorised catch-all, demoted so a stray non-food item can't sit up top).
 * Derived from CATEGORY_GROUPS so there is a single definition: adjust the group
 * and the feed ordering follows automatically. FOOD is simply the complement.
 */
export const NONFOOD_CATEGORIES: Category[] =
  CATEGORY_GROUPS.find((g) => g.key === "nonfood")?.categories ?? [];

export const FOOD_CATEGORIES: Category[] = ALL_CATEGORIES.filter(
  (c) => !NONFOOD_CATEGORIES.includes(c),
);

/**
 * The Top-deals hero draws from just two worlds — fresh and drinks — and mixes
 * the biggest discounts from each. Kept as two separate sets (rather than one
 * union) so the hero can interleave them and guarantee both are represented.
 * Alcohol is deliberately excluded from the drinks set so the hero never opens on
 * booze; add Category.ALCOHOL here to include it.
 */
export const HERO_FRESH: Category[] = CATEGORY_GROUPS[0].categories;
export const HERO_DRINKS: Category[] = [Category.DRANKEN, Category.SODA];
