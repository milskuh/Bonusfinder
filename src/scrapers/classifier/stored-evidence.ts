// src/scrapers/classifier/stored-evidence.ts
// Rebuild a stored product's evidence (store labels, description, allowed set)
// from the database, for the backfill export and for db:recategorize.
//
// Labels come from the product's offers (Offer.storeCategory, filled once rollout
// step 2 runs in the scrape). Until then they come from a dry-scrape dump
// (`npm run db:scrape -- --dry --dump offers.json`), matched on store + name, and
// failing that from Product.subcategory for the stores that store their label
// there in the same format.
import { readFileSync } from "node:fs";
import { Category } from "@prisma/client";
import { labelVerdict, type LabelVerdict } from "../taxonomy";
import type { ClassifierInput } from "./classify";

/** Stores whose Product.subcategory has the same format as Offer.storeCategory. */
export const LABEL_IN_SUBCATEGORY = new Set(["ah", "dirk", "dekamarkt", "hoogvliet", "plus", "gall"]);

export type DumpedOffer = { store: string; name: string; brand: string | null; storeCategory: string | null; description: string | null };
export type Dump = Map<string, DumpedOffer>;

/** Read a dry-scrape dump, keyed on store|name. No path: an empty dump. */
export function loadDump(file: string | undefined): Dump {
  const offers: DumpedOffer[] = file ? JSON.parse(readFileSync(file, "utf8")) : [];
  return new Map(offers.map((o) => [`${o.store}|${o.name}`, o]));
}

/** The product fields the evidence is built from. */
export interface StoredProduct {
  id: string;
  name: string;
  brand: string | null;
  description: string | null;
  subcategory: string | null;
  offers: { storeCategory: string | null; supermarket: { slug: string } }[];
}

export type LabelSource = "offer" | "dump" | "subcategory" | "none";

export interface StoredEvidence {
  /** What the classifier sees; inputHash(input) is the cache key. */
  input: ClassifierInput;
  /** The stores' labels combined into one verdict, for decideCategory(). */
  verdict: LabelVerdict;
  /** Where each store's label came from, in input.stores order. */
  labelSources: LabelSource[];
  /** The stores' allowed sets didn't overlap, so the union was used. */
  multiStoreConflict: boolean;
}

/**
 * Combine the allowed sets of a product sold at several stores (§4.4): the
 * intersection when it isn't empty, else the union (a conflict, reported).
 */
export function combineAllowed(sets: (readonly Category[])[]): { allowed: Category[] | null; conflict: boolean } {
  if (sets.length === 0) return { allowed: null, conflict: false };
  const [first, ...rest] = sets;
  const both = first.filter((c) => rest.every((s) => s.includes(c)));
  if (both.length) return { allowed: both, conflict: false };
  return { allowed: [...new Set(sets.flat())], conflict: true };
}

/**
 * Build a product's evidence. The caller passes its current offers when it has
 * any (that is what the backfill classified), else all of them.
 */
export function storedEvidence(p: StoredProduct, dump: Dump): StoredEvidence {
  const stores = [...new Set(p.offers.map((o) => o.supermarket.slug))].sort();
  const labels: string[] = [];
  const labelSources: LabelSource[] = [];
  const verdicts: LabelVerdict[] = [];
  let description = p.description;
  for (const store of stores) {
    const d = dump.get(`${store}|${p.name}`);
    let label = p.offers.find((o) => o.supermarket.slug === store && o.storeCategory)?.storeCategory ?? null;
    let from: LabelSource = "none";
    if (label) from = "offer";
    else if (d?.storeCategory) { label = d.storeCategory; from = "dump"; }
    else if (LABEL_IN_SUBCATEGORY.has(store) && p.subcategory) { label = p.subcategory; from = "subcategory"; }
    labelSources.push(from);
    description ??= d?.description ?? null;
    if (label) {
      labels.push(label);
      verdicts.push(labelVerdict(store, label));
    }
  }

  const sets = verdicts.flatMap((v) => (v.kind === "mapped" ? [v.allowed] : []));
  const { allowed, conflict } = combineAllowed(sets);
  const uniqueLabels = [...new Set(labels)];
  let verdict: LabelVerdict;
  if (allowed) {
    verdict = { kind: "mapped", label: uniqueLabels.join(" | "), allowed, conflict: conflict || verdicts.some((v) => v.kind === "mapped" && v.conflict) };
  } else {
    verdict = verdicts.find((v) => v.kind === "unknown") ?? verdicts.find((v) => v.kind === "uninformative") ?? { kind: "none" };
  }

  return {
    input: { id: p.id, name: p.name, brand: p.brand, stores, labels: uniqueLabels, description, allowed },
    verdict,
    labelSources,
    multiStoreConflict: conflict,
  };
}
