"use client";

import { Heart } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLang } from "@/components/language-provider";
import { useFavoriteIds, useToggleFavorite } from "@/hooks/use-favorites";

// Floating white circle that sits over the product image. `hover:text-red-500`
// tints an unfilled heart red on hover (it inherits currentColor).
// The button floats over the card's product-image tile, which stays light even
// in dark mode, so the white circle is intentional in both themes.
const base =
  "grid size-10 place-items-center rounded-full border border-neutral-200 bg-white text-neutral-400 shadow-sm transition hover:scale-105 hover:text-red-500";

export function FavoriteButton({
  productId,
  className,
}: {
  productId: string;
  className?: string;
}) {
  const { t } = useLang();
  // Signed in: saved on the account. Signed out: saved in this browser at once,
  // with a short notice (use-favorites.ts); no sign-in window.
  const { data: ids } = useFavoriteIds();
  const toggle = useToggleFavorite();

  const isFav = ids?.has(productId) ?? false;

  return (
    <button
      onClick={() => toggle.mutate({ productId, add: !isFav })}
      aria-pressed={isFav}
      aria-label={isFav ? t("fav.remove") : t("fav.add")}
      title={isFav ? t("fav.remove") : t("fav.add")}
      className={cn(base, className)}
    >
      <Heart
        className={cn(
          "size-[18px] transition-colors",
          isFav && "fill-red-500 text-red-500",
        )}
      />
    </button>
  );
}
