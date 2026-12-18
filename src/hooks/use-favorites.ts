"use client";

// Favorites, with an account on the server (/api/favorites) and without one in
// this browser (use-local-favorites.ts). Components don't need to know which:
// the same hooks serve both. Signing in moves the browser's list to the account
// (components/favorites-merge.tsx).
import { useAuth } from "@clerk/nextjs";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLang } from "@/components/language-provider";
import { showNotice } from "@/components/notice";
import { addLocalFavoriteId, removeLocalFavoriteId, useLocalFavoriteIds } from "@/hooks/use-local-favorites";

const IDS_KEY = ["favorites", "ids"] as const;
const LIST_KEY = ["favorites", "list"] as const;

// A favorited product with its cheapest active offer (as serialized by
// GET /api/favorites). Decimals arrive as strings over JSON.
export type FavoriteItem = {
  id: string;
  productId: string;
  createdAt: string;
  product: {
    id: string;
    name: string;
    nameEn: string | null;
    nameBrand?: string | null;
    brand: string | null;
    imageUrl: string | null;
    category: string;
    subcategory: string | null;
    contentAmount: string | null;
    contentUnit: string | null;
    offers: Array<{
      id: string;
      salePrice: string | null;
      originalPrice: string | null;
      discountPercent: number | null;
      offerText: string | null;
      pricePerUnit: string | null;
      pricePerUnitOf: string | null;
      validUntil: string;
      supermarket: { slug: string; name: string; logoUrl: string | null };
    }>;
  };
};

async function fetchFavorites(): Promise<{ items: FavoriteItem[] }> {
  const res = await fetch("/api/favorites");
  if (res.status === 401) return { items: [] };
  if (!res.ok) throw new Error(`Kon favorieten niet laden (${res.status})`);
  return res.json();
}

async function fetchFavoriteIds(): Promise<string[]> {
  const { items } = await fetchFavorites();
  return items.map((f) => f.productId);
}

async function mutateFavorite(productId: string, add: boolean): Promise<void> {
  const res = await fetch("/api/favorites", {
    method: add ? "POST" : "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ productId }),
  });
  if (!res.ok) throw new Error(`Favoriet bijwerken mislukt (${res.status})`);
}

/** The products of a device's favorites, with their deals now (signed out). */
async function lookupFavorites(ids: string[]): Promise<{ items: FavoriteItem[] }> {
  if (ids.length === 0) return { items: [] };
  const res = await fetch("/api/products/lookup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  });
  if (!res.ok) throw new Error(`Kon favorieten niet laden (${res.status})`);
  const { items } = (await res.json()) as { items: Omit<FavoriteItem, "createdAt">[] };
  return { items: items.map((item) => ({ ...item, createdAt: "" })) };
}

/** Set of favorited productIds: the account's when signed in, else this browser's. */
export function useFavoriteIds(): { data: Set<string> | undefined } {
  const { isSignedIn } = useAuth();
  const local = useLocalFavoriteIds();
  const account = useQuery({
    queryKey: IDS_KEY,
    queryFn: fetchFavoriteIds,
    enabled: !!isSignedIn,
    select: (ids) => new Set(ids),
  });
  const localSet = setOf(local);
  return isSignedIn ? { data: account.data } : { data: localSet };
}

const setCache = new WeakMap<string[], Set<string>>();
/** One Set per stored list (use-local-favorites keeps the array until it changes). */
function setOf(ids: string[]): Set<string> {
  let set = setCache.get(ids);
  if (!set) setCache.set(ids, (set = new Set(ids)));
  return set;
}

/** Full favorites list for the favorites page (signed in). */
export function useFavorites() {
  const { isSignedIn } = useAuth();
  return useQuery({
    queryKey: LIST_KEY,
    queryFn: fetchFavorites,
    enabled: !!isSignedIn,
  });
}

/**
 * This browser's favorites with their deals now (signed out). The list keeps the
 * order of the browser's ids; one removed here drops out without a new request.
 */
export function useLocalFavorites() {
  const { isSignedIn, isLoaded } = useAuth();
  const ids = useLocalFavoriteIds();
  // The ids last asked for. A removal only filters what is there; an id that
  // wasn't asked for yet (saved in another tab) asks again for the whole list.
  const [requested, setRequested] = useState<string[] | null>(null);
  const hydrated = useHydrated();
  useEffect(() => {
    if (!hydrated) return;
    if (requested === null || ids.some((id) => !requested.includes(id))) setRequested(ids);
  }, [hydrated, ids, requested]);
  const query = useQuery({
    queryKey: ["favorites", "local", requested],
    queryFn: () => lookupFavorites(requested ?? []),
    enabled: isLoaded && !isSignedIn && requested !== null,
    placeholderData: (prev) => prev,
  });
  const keep = setOf(ids);
  const items = query.data?.items.filter((item) => keep.has(item.productId));
  return { ...query, isPending: query.isPending || requested === null, data: query.data && { items: items ?? [] } };
}

/** False on the server and during hydration, true after: localStorage is readable. */
function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  return hydrated;
}

/**
 * Toggle a favorite: on the account with an optimistic update of the id set, or
 * in this browser when signed out, with a short notice that it is kept on this
 * device only.
 */
export function useToggleFavorite() {
  const { isSignedIn } = useAuth();
  const { t } = useLang();
  const account = useAccountToggle();
  if (isSignedIn) return account;
  return {
    mutate: ({ productId, add }: { productId: string; add: boolean }) => {
      if (!add) {
        removeLocalFavoriteId(productId);
        return;
      }
      const result = addLocalFavoriteId(productId);
      if (result.full) showNotice({ text: t("fav.localFull") });
      else if (result.added) {
        const onFavorites = typeof window !== "undefined" && window.location.pathname === "/favorites";
        showNotice({
          text: t("fav.savedLocal"),
          link: onFavorites ? undefined : { href: "/favorites", label: t("fav.viewFavorites") },
        });
      }
    },
  };
}

function useAccountToggle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ productId, add }: { productId: string; add: boolean }) =>
      mutateFavorite(productId, add),
    onMutate: async ({ productId, add }) => {
      await qc.cancelQueries({ queryKey: IDS_KEY });
      const prev = qc.getQueryData<string[]>(IDS_KEY);
      qc.setQueryData<string[]>(IDS_KEY, (old = []) =>
        add ? [...new Set([...old, productId])] : old.filter((id) => id !== productId),
      );
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) qc.setQueryData(IDS_KEY, ctx.prev);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["favorites"] });
    },
  });
}
