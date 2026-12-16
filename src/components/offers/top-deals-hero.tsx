"use client";

// "Top deals deze week" — a curated strip above the main grid that opens the
// unfiltered feed on the biggest discounts, drawn from two worlds only: fresh
// (Vers) and drinks (Dranken, excl. alcohol). It fetches each world's
// discount-sorted slice separately and *interleaves* them, so both are always
// represented rather than one steep-discount category crowding the other out.
// A horizontal scroll row with real overflow + arrow controls (desktop) and
// touch/scroll-snap (mobile) makes it a proper carousel, not more grid.
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useOffers } from "@/hooks/use-offers";
import { HERO_MAX, HERO_MIN, heroItems, heroQueries, type HeroInitial } from "@/lib/offers-query";
import { useLang } from "@/components/language-provider";
import { Skeleton } from "@/components/ui/skeleton";
import { OfferCard } from "./offer-card";

const MAX = HERO_MAX;

function HeroSkeleton() {
  return (
    <div className="w-[9.75rem] shrink-0 snap-start sm:w-[13.5rem]">
      <div className="overflow-hidden rounded-[20px] bg-card p-1.5 sm:p-[7px]">
        <Skeleton className="aspect-[3/2] w-full rounded-[14px]" />
        <div className="flex flex-col gap-2 p-2 sm:p-3">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-6 w-20" />
        </div>
      </div>
    </div>
  );
}

export function TopDealsHero({
  supermarkets = [],
  categories = [],
  title,
  initial,
}: {
  supermarkets?: string[];
  categories?: string[];
  /** First pages rendered on the server, for exactly this filter (so the strip is in the HTML). */
  initial?: HeroInitial;
  /** The heading for the number of deals shown ("De 12 scherpste ... van week 50"). */
  title: (count: number) => string;
}) {
  const { t } = useLang();

  // The hero reflects the active filters so it never disappears mid-browse. With
  // no category filter it keeps the default Vers + Dranken interleave; once the
  // user picks categories it shows the biggest discounts within those instead.
  // Either way an active supermarket filter is applied. Only the live branch's
  // queries fetch (the other is disabled), so this stays cheap.
  const usingCategoryFilter = categories.length > 0;

  const q = heroQueries(supermarkets, categories);
  const fresh = useOffers(q.fresh, { enabled: !usingCategoryFilter, initialPage: initial?.fresh });
  const drinks = useOffers(q.drinks, { enabled: !usingCategoryFilter, initialPage: initial?.drinks });
  const filtered = useOffers(q.filtered, { enabled: usingCategoryFilter, initialPage: initial?.filtered });

  const isPending = usingCategoryFilter
    ? filtered.isPending
    : fresh.isPending || drinks.isPending;
  const items = heroItems(
    {
      fresh: fresh.data?.pages[0]?.items,
      drinks: drinks.data?.pages[0]?.items,
      filtered: filtered.data?.pages[0]?.items,
    },
    usingCategoryFilter,
  );

  // Track scroll position so the arrows disable at each end (and hide entirely
  // when the row doesn't overflow — nothing to page through).
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [edges, setEdges] = useState({ atStart: true, atEnd: true });
  const updateEdges = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const atStart = el.scrollLeft <= 1;
    const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
    setEdges({ atStart, atEnd });
  }, []);

  useEffect(() => {
    updateEdges();
    const el = scrollerRef.current;
    if (!el) return;
    el.addEventListener("scroll", updateEdges, { passive: true });
    window.addEventListener("resize", updateEdges);
    return () => {
      el.removeEventListener("scroll", updateEdges);
      window.removeEventListener("resize", updateEdges);
    };
  }, [updateEdges, items.length]);

  const page = (dir: 1 | -1) => {
    const el = scrollerRef.current;
    if (!el) return;
    // Page by ~80% of the visible width so a card or two always stays for context.
    el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: "smooth" });
  };

  // Don't spend the space on a weak hero: once loaded, a handful of real
  // discounts is the bar. (Fresh + drinks discounts are plentiful, so this
  // rarely hides.)
  if (!isPending && items.length < HERO_MIN) return null;

  const hasOverflow = !(edges.atStart && edges.atEnd);

  return (
    // Lives in the mint title band (offers-feed.tsx), under a thin line.
    <section
      aria-labelledby="top-deals-heading"
      className="border-t border-band-line pt-4 pb-5 sm:pt-6 sm:pb-9"
    >
      <div className="mb-3 flex items-center gap-2 sm:mb-4">
        <h2
          id="top-deals-heading"
          className="text-lg leading-tight font-semibold tracking-[-0.02em] sm:text-[23px]"
        >
          {title(isPending ? MAX : items.length)}
        </h2>

        {/* Desktop arrow controls — hidden on touch, where the row scrolls by
            finger. Pushed to the right of the header row. */}
        {!isPending && hasOverflow && (
          <div className="ml-auto hidden items-center gap-1.5 sm:flex">
            <button
              type="button"
              onClick={() => page(-1)}
              disabled={edges.atStart}
              aria-label={t("hero.prev")}
              className="grid size-11 place-items-center rounded-xl bg-card text-card-foreground transition hover:bg-card/80 disabled:cursor-default disabled:opacity-45"
            >
              <ChevronLeft className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => page(1)}
              disabled={edges.atEnd}
              aria-label={t("hero.next")}
              className="grid size-11 place-items-center rounded-xl bg-card text-card-foreground transition hover:bg-card/80 disabled:cursor-default disabled:opacity-45"
            >
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>
        )}
      </div>

      <div
        ref={scrollerRef}
        // Proximity (not mandatory) snap: still snaps to a card at rest, but a
        // mandatory snap yanks the arrows' smooth programmatic scroll back to the
        // first snap point, so the carousel wouldn't page. See page().
        className="-mx-4 flex snap-x snap-proximity scroll-px-4 gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:scroll-px-0 sm:gap-3.5 sm:px-0 [&::-webkit-scrollbar]:hidden"
      >
        {isPending
          ? Array.from({ length: 6 }).map((_, i) => <HeroSkeleton key={i} />)
          : // The strip sits right under the H1: its first photos are above
            // the fold, the very first the likely LCP image.
            items.map((offer, i) => (
              <div key={offer.id} className="w-[9.75rem] shrink-0 snap-start sm:w-[13.5rem]">
                <OfferCard
                  offer={offer}
                  hideBestBadge
                  compact
                  imagePriority={i === 0 ? "high" : i < 6 ? "eager" : "lazy"}
                />
              </div>
            ))}
      </div>
    </section>
  );
}
