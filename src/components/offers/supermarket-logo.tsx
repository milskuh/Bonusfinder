"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { supermarketBrand, supermarketTile } from "@/lib/supermarkets";

type Supermarket = { slug: string; name: string; logoUrl: string | null };

/**
 * A store's identity as a small square tile: every store's logo at the same
 * size and shape (/public/logos/tiles, see supermarketTile), so a row of cards
 * or filter chips reads evenly. A store without a tile shows its regular logo
 * on a white square; with no logo at all (or a dead file) its short badge, so
 * the tile is never empty or broken. Size it with a `size-*` class (default 28px).
 */
export function SupermarketLogo({
  supermarket,
  className,
}: {
  supermarket: Supermarket;
  className?: string;
}) {
  const [broken, setBroken] = useState(false);
  const tile = supermarketTile(supermarket.slug);
  const src = tile ?? supermarket.logoUrl;

  if (!src || broken) {
    return (
      <span
        role="img"
        aria-label={supermarket.name}
        className={cn(
          "inline-grid size-7 shrink-0 place-items-center rounded-[7px] bg-white text-[9px] font-bold text-neutral-700 ring-1 ring-black/5",
          className,
        )}
      >
        {supermarketBrand(supermarket.slug).badge || supermarket.name.slice(0, 2)}
      </span>
    );
  }

  return (
    // Plain <img>: logos are static local assets, so next/image's optimisation
    // buys nothing here; onError covers a missing file cleanly.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={supermarket.name}
      width={28}
      height={28}
      onError={() => setBroken(true)}
      className={cn(
        "block size-7 shrink-0 rounded-[7px] object-contain ring-1 ring-black/5",
        !tile && "bg-white p-0.5",
        className,
      )}
    />
  );
}
