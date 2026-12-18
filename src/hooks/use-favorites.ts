"use client";

// Favorites, with an account on the server (/api/favorites) and without one in
// this browser (use-local-favorites.ts). Components don't need to know which:
// the same hooks serve both. Signing in moves the browser's list to the account
// (components/local-merge.tsx).
import { useAuth } from "@clerk/nextjs";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLang } from "@/components/language-provider";
import { showNotice } from "@/components/notice";
import { addLocalFavoriteId, removeLocalFavoriteId, useLocalFavoriteIds } from "@/hooks/use-local-favorites";
import { setOf, useProductLookup } from "@/hooks/use-product-lookup";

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
  const ids = useLocalFavoriteIds();
  const { items, ...state } = useProductLookup("favorites", ids);
  return { ...state, data: items && { items: items.map((item) => ({ ...item, createdAt: "" })) } };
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
