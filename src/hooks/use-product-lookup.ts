"use client";

// Products for ids kept in this browser (signed-out favorites and basket), with
// each one's cheapest deal now, from POST /api/products/lookup. Asked once for
// the stored ids; a removal only filters what is there, and an id that wasn't
// asked for yet (saved in another tab) asks again for the whole list.
import { useEffect, useState } from "react";
import { useAuth } from "@clerk/nextjs";
import { useQuery } from "@tanstack/react-query";
import type { FavoriteItem } from "./use-favorites";

/** A product as the lookup returns it (the favorites page's shape, without createdAt). */
export type LookupItem = Omit<FavoriteItem, "createdAt">;

async function lookupProducts(ids: string[]): Promise<LookupItem[]> {
  if (ids.length === 0) return [];
  const res = await fetch("/api/products/lookup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  });
  if (!res.ok) throw new Error(`Kon producten niet laden (${res.status})`);
  return ((await res.json()) as { items: LookupItem[] }).items;
}

/** False on the server and during hydration, true after: localStorage is readable. */
export function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  return hydrated;
}

const setCache = new WeakMap<readonly string[], Set<string>>();
/** One Set per id list (the local stores keep the array until it changes). */
export function setOf(ids: readonly string[]): Set<string> {
  let set = setCache.get(ids);
  if (!set) setCache.set(ids, (set = new Set(ids)));
  return set;
}

/** The products for `ids`, in the order of the ids, only while signed out. */
export function useProductLookup(scope: string, ids: readonly string[]) {
  const { isSignedIn, isLoaded } = useAuth();
  const [requested, setRequested] = useState<readonly string[] | null>(null);
  const hydrated = useHydrated();
  useEffect(() => {
    if (!hydrated) return;
    if (requested === null || ids.some((id) => !requested.includes(id))) setRequested(ids);
  }, [hydrated, ids, requested]);
  const query = useQuery({
    queryKey: [scope, "local", requested],
    queryFn: () => lookupProducts([...(requested ?? [])]),
    enabled: isLoaded && !isSignedIn && requested !== null,
    placeholderData: (prev) => prev,
  });
  const keep = setOf(ids);
  return {
    isPending: query.isPending || requested === null,
    isError: query.isError,
    error: query.error,
    items: query.data?.filter((item) => keep.has(item.productId)),
  };
}
