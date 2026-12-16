"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDownUp, ChevronDown, Loader2, Search, Store, X } from "lucide-react";
import { useOffers, type OffersResponse } from "@/hooks/use-offers";
import { dateTimeLabel, filterPath } from "@/lib/seo";
import { feedHeading, feedSectionTitles } from "@/lib/feed-heading";
import type { LandingIntro } from "@/lib/landing-intro";
import { FEED_PAGE_SIZE, type HeroInitial } from "@/lib/offers-query";
import { useSupermarkets } from "@/hooks/use-supermarkets";
import type { OfferSort, Timeframe } from "@/lib/validation/filters";
import { categoryLabel, sortCategoriesByLabel } from "@/lib/categories";
import { supermarketBrand } from "@/lib/supermarkets";
import { useLang } from "@/components/language-provider";
import type { TKey } from "@/lib/i18n";
import { OfferCard } from "./offer-card";
import { TopDealsHero } from "./top-deals-hero";
import { SupermarketLogo } from "./supermarket-logo";
import { ChipRow } from "./chip-row";
import { Skeleton } from "@/components/ui/skeleton";
import styles from "./offers-feed.module.css";

const SORTS: { value: OfferSort; labelKey: TKey }[] = [
  { value: "newest", labelKey: "sort.newest" },
  { value: "discount", labelKey: "sort.discount" },
  { value: "price", labelKey: "sort.price" },
  { value: "unitPrice", labelKey: "sort.unitPrice" },
];

const TIMEFRAMES: { value: Timeframe; labelKey: TKey }[] = [
  { value: "current", labelKey: "timeframe.current" },
  { value: "upcoming", labelKey: "timeframe.upcoming" },
];

/** Cards in the widest grid row (xl:grid-cols-5). */
const FIRST_ROW = 5;

/** Same items in the same order (filter lists are tiny). */
const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

function OfferSkeleton() {
  // Mirrors the compact <OfferCard> geometry (padding + type scale) so the grid
  // doesn't jump when real cards replace the skeletons on first paint.
  return (
    <div className="overflow-hidden rounded-[22px] bg-card p-1.5 sm:p-2">
      <Skeleton className="aspect-[4/3] w-full rounded-2xl sm:aspect-square" />
      <div className="flex flex-col gap-2 p-2 sm:p-3">
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-2/3" />
        <Skeleton className="mt-1 h-6 w-20 sm:h-7 sm:w-24" />
        <div className="mt-1.5 flex items-center justify-between border-t border-border pt-2 sm:mt-2">
          <Skeleton className="h-2.5 w-12" />
          <Skeleton className="h-2.5 w-12" />
        </div>
      </div>
    </div>
  );
}

export interface OffersFeedProps {
  /** Store filter the page opens with (database slugs), e.g. ["ah"] on /albert-heijn. */
  initialSupermarkets?: string[];
  /** Category filter the page opens with, e.g. ["ALCOHOL"] on /alcohol. */
  initialCategories?: string[];
  /**
   * The first page of that filter (newest first, this week), fetched on the
   * server so the offers are in the HTML for search engines and AI crawlers.
   */
  initialPage?: OffersResponse;
  /** When the page's offers were last fetched (ISO), shown under the H1 on the page's own view. */
  updatedAt?: string | null;
  /**
   * The page's H1 with week and dates, and the answer block under it
   * (landing-intro.ts). Used on the page's own view; a changed filter falls
   * back to the generic heading.
   */
  intro?: LandingIntro | null;
  /** The store's own offers page, for the source line; null on category pages (several stores). */
  source?: { href: string; label: string } | null;
  /** The top-deals strip for the page's own filter, fetched on the server. */
  heroInitial?: HeroInitial;
  /** The week the page opens on: "upcoming" on /albert-heijn/volgende-week. */
  initialTimeframe?: Timeframe;
}

export function OffersFeed({
  initialSupermarkets = [],
  initialCategories = [],
  initialPage,
  updatedAt,
  intro,
  source,
  heroInitial,
  initialTimeframe = "current",
}: OffersFeedProps = {}) {
  const { t, locale } = useLang();
  // Filter chips read alphabetically in whichever language is active.
  const orderedCategories = useMemo(() => sortCategoriesByLabel(locale), [locale]);
  const [sort, setSort] = useState<OfferSort>("newest");
  const [timeframe, setTimeframe] = useState<Timeframe>(initialTimeframe);
  // Props are identical on the server and the client, so seeding state from them
  // can't cause a hydration mismatch (unlike reading the URL during render).
  const [categories, setCategories] = useState<string[]>(initialCategories);
  const [supermarkets, setSupermarkets] = useState<string[]>(initialSupermarkets);
  // Mobile-only: the store chips live behind a collapsible "Winkels" disclosure
  // so they don't add a permanent panel above the fold. Always shown at lg (a
  // chip row under the categories), where this flag is ignored.
  const [storesOpen, setStoresOpen] = useState(false);
  // The stores to offer as chips: only those with active offers (empty until
  // loaded). Failure/empty simply renders no store row — the feed still works.
  const { data: stores = [] } = useSupermarkets();
  // `rawQuery` mirrors the input on every keystroke; `query` is the debounced
  // term that actually drives the fetch + URL, so we don't fire a request per
  // keystroke.
  const [rawQuery, setRawQuery] = useState("");
  const [query, setQuery] = useState("");
  const firstSyncRef = useRef(true);

  // Hydrate the active filters from the URL's query once, so a shared/refreshed
  // link keeps its search term, sort and week. A single store/category comes
  // from the path (the page passes it in as props); the supermarkets/categories
  // params still work for multi-select views and old links. Read post-mount (not
  // a lazy initializer) to avoid an SSR vs. client hydration mismatch. Multi-value
  // params are comma-separated, matching parseOfferFilters on the server.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const list = (key: string) => {
      const v = sp.get(key);
      return v ? v.split(",").filter(Boolean) : [];
    };
    const fromUrl = sp.get("q")?.trim() ?? "";
    if (fromUrl) {
      setRawQuery(fromUrl);
      setQuery(fromUrl);
    }
    const cats = list("categories");
    if (cats.length) setCategories(cats);
    const storeSlugs = list("supermarkets");
    if (storeSlugs.length) setSupermarkets(storeSlugs);
    if (sp.get("timeframe") === "upcoming") setTimeframe("upcoming");
    const sortParam = sp.get("sort");
    if (sortParam && SORTS.some((s) => s.value === sortParam)) {
      setSort(sortParam as OfferSort);
    }
  }, []);

  // Debounce keystrokes (~300 ms) into the effective search term.
  useEffect(() => {
    const id = setTimeout(() => setQuery(rawQuery.trim()), 300);
    return () => clearTimeout(id);
  }, [rawQuery]);

  // The page's own view: the filter and week it opened with, newest first.
  // Only then do the server-rendered first page and the page's timestamp apply.
  const pageView =
    !query &&
    sort === "newest" &&
    timeframe === initialTimeframe &&
    sameList(categories, initialCategories) &&
    sameList(supermarkets, initialSupermarkets);
  // ?pagina=N (a later page of a store/category page) only while that view is shown.
  const startPage = pageView ? (initialPage?.page ?? 1) : 1;

  // Mirror the active filters to the URL so a filtered view is shareable and
  // survives refresh — via the history API, which avoids forcing the Suspense
  // boundary that useSearchParams would require. The infinite query resets on
  // its own because these are part of its query key.
  //
  // One store and/or one category become a clean path (/albert-heijn,
  // /alcohol, /albert-heijn/alcohol: the pages that render the same feed on a
  // refresh); several stores or categories fall back to ?supermarkets= /
  // ?categories= on "/". Search, week and sort stay query parameters: they
  // reorder or narrow the same page rather than make a new one. Skip the
  // initial mount so we don't rewrite the URL before hydration.
  useEffect(() => {
    if (firstSyncRef.current) {
      firstSyncRef.current = false;
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const sync = (key: string, value: string) => {
      if (value) params.set(key, value);
      else params.delete(key);
    };
    const path = filterPath(supermarkets, categories, timeframe);
    sync("q", query);
    sync("categories", path == null ? categories.join(",") : "");
    sync("supermarkets", path == null ? supermarkets.join(",") : "");
    // Only 'upcoming' is written; 'current' is the default, so it stays out of the URL.
    // ... unless the path already says it (/albert-heijn/volgende-week).
    sync("timeframe", timeframe === "upcoming" && !path?.endsWith("/volgende-week") ? "upcoming" : "");
    // Only a non-default sort is written; 'newest' is the default, so it stays out of the URL.
    sync("sort", sort === "newest" ? "" : sort);
    sync("pagina", startPage > 1 ? String(startPage) : "");
    const qs = params.toString();
    const target = `${path ?? "/"}${qs ? `?${qs}` : ""}`;
    if (target !== window.location.pathname + window.location.search) {
      window.history.replaceState(window.history.state, "", target);
    }
  }, [query, categories, supermarkets, timeframe, sort, startPage]);

  // When the active filters change while you're down in the grid, go back to
  // where the results start: the filter bar stays docked at the top and the new
  // offers begin right under it. Without this, switching filters deep in the
  // infinite list strands you at the bottom of the new (often shorter) result
  // set, and the scroll check below would load page after page to reach that
  // stale depth. Above that point (header, top deals) the page doesn't move:
  // it used to jump all the way to the top, which felt rough. A layout effect,
  // so the stale position is never painted. Skips the first mount to keep
  // back-navigation scroll.
  const mainRef = useRef<HTMLDivElement | null>(null);
  const firstScrollRef = useRef(true);
  useLayoutEffect(() => {
    if (firstScrollRef.current) {
      firstScrollRef.current = false;
      return;
    }
    const top = mainRef.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) window.scrollTo({ top: window.scrollY + top, behavior: "instant" });
  }, [query, sort, timeframe, categories, supermarkets]);

  // Phones and tablets: the docked filter bar slides away while you scroll down
  // through the offers and comes back on any scroll up, so it doesn't keep a
  // fifth of the screen. It stays while you type a search or the store list is
  // open. Set as a data attribute rather than state, so scrolling never
  // re-renders the feed; the CSS acts on it only below lg, where the bar is
  // tallest and the screen shortest.
  const barRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const bar = barRef.current;
    const main = mainRef.current;
    if (!bar || !main) return;
    let lastY = window.scrollY;
    let raf = 0;
    const update = () => {
      raf = 0;
      const y = window.scrollY;
      // Ignore jitter (and iOS bounce) below a few pixels.
      if (Math.abs(y - lastY) < 8) return;
      const down = y > lastY;
      lastY = y;
      const typing =
        document.activeElement instanceof HTMLInputElement && bar.contains(document.activeElement);
      const hide =
        down &&
        main.getBoundingClientRect().top < 0 &&
        !typing &&
        !bar.querySelector('[aria-expanded="true"]');
      bar.toggleAttribute("data-hidden", hide);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    // Tabbing into a hidden bar brings it back.
    const show = () => bar.removeAttribute("data-hidden");
    window.addEventListener("scroll", onScroll, { passive: true });
    bar.addEventListener("focusin", show);
    return () => {
      window.removeEventListener("scroll", onScroll);
      bar.removeEventListener("focusin", show);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  const {
    data,
    isPending,
    isError,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useOffers(
    {
      q: query,
      sort,
      timeframe,
      categories,
      supermarkets,
      pageSize: FEED_PAGE_SIZE,
    },
    {
      // The server-rendered first page belongs to the page's own filter only.
      initialPage: pageView ? initialPage : undefined,
    },
  );

  // H1 + subtitle follow the filter: "Albert Heijn bonus deze week" on
  // /albert-heijn, and the same text when you pick AH on the home page.
  const pageIntro = pageView && intro ? intro[locale] : null;
  // Specific headings for the top-deals strip and the grid (week number on
  // the page's own view).
  const sectionTitles = feedSectionTitles({
    supermarkets,
    categories,
    locale,
    timeframe,
    week: pageView ? intro?.week : null,
    query,
  });
  const heading = pageIntro
    ? { title: pageIntro.h1, subtitle: pageIntro.answer }
    : feedHeading(supermarkets, categories, locale, timeframe);

  // Flatten all fetched pages into one list, de-duplicating by id. Offset
  // pagination can repeat a row across a page boundary (rows sharing a sort key,
  // or a new ingest shifting the window between fetches). The server sorts with
  // a unique tiebreaker (see getOffers) so overlaps shouldn't happen — but a
  // duplicate `key` here would corrupt the grid, so we guard anyway. The total
  // (count across every matching offer) lives on each page — read the first.
  const seen = new Set<string>();
  const offers = (data?.pages.flatMap((p) => p.items) ?? []).filter((o) => {
    if (seen.has(o.id)) return false;
    seen.add(o.id);
    return true;
  });
  const total = data?.pages[0]?.total ?? null;

  // Empty-state copy. For an unfiltered 'next week' view, the deals simply aren't
  // published yet (see Phase 0: e.g. AH reveals them only from Friday), so
  // reassure rather than imply an empty category. A text-search miss gets its own
  // "no results for this search" wording (not "category"); a plain category/store
  // filter miss keeps the generic message.
  const noNarrowing = !query && categories.length === 0 && supermarkets.length === 0;
  // The Top-deals hero rides along while browsing: shown for this week and for
  // next week whenever the user isn't running a text search (where a curated
  // strip is noise). It reflects the active week and store/category filters (see
  // TopDealsHero) and is independent of the grid's sort, so it stays put as
  // filters and sort change rather than vanishing. It hides itself while a week
  // has too few discounted deals (next week before the folders are out).
  // Not on ?pagina=2 and further: the strip belongs to the first page.
  const showHero = !query && startPage === 1;
  const emptyMessage =
    timeframe === "upcoming" && noNarrowing
      ? t("offers.emptyUpcoming")
      : query
        ? t("offers.emptySearch")
        : t("offers.empty");

  // Infinite scroll: load the next page when the sentinel below the grid is
  // within ~a screen of the viewport, so scrolling stays smooth. The page has
  // content below the feed (store/category links), so a fast scroll or the End
  // key can jump right past the sentinel; an IntersectionObserver only fires
  // when the sentinel crosses the viewport edge, so it would then never load
  // again. A scroll check also loads while the sentinel is just above the
  // viewport (up to two screens), without loading every page for a reader who
  // is far down in the footer. The effect re-runs when hasNextPage /
  // isFetchingNextPage change (also when the sentinel (un)mounts).
  //
  // One request per page: isFetchingNextPage only turns true after React
  // re-renders, a few frames after the call, and until then every scroll frame
  // still runs check(). By default fetchNextPage cancels a running fetch and
  // starts a new one, and since fetch() here ignores the abort signal, each of
  // those calls reached the server: page 5 was requested four times. So call it
  // once per effect run (`requested`), and with cancelRefetch: false so a call
  // during a fetch joins it instead of starting another.
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasNextPage || isFetchingNextPage) return;
    let raf = 0;
    let requested = false;
    const check = () => {
      raf = 0;
      if (requested) return;
      const top = el.getBoundingClientRect().top;
      const vh = window.innerHeight;
      if (top < vh + 600 && top > -2 * vh) {
        requested = true;
        // If the call only joined another fetch (a background refetch), this
        // effect won't re-run for it, so allow a new check once it settles.
        fetchNextPage({ cancelRefetch: false }).finally(() => {
          requested = false;
        });
      }
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(check);
    };
    check();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  // Scroll-reveal fallback. Where CSS scroll-driven animations are supported
  // (animation-timeline: view()), the stylesheet reveals each panel/card on its
  // own and this effect bails — no JS. Otherwise we drive the same reveal with
  // an IntersectionObserver, marking elements .revealShown as they enter. A
  // MutationObserver re-scans so cards added by infinite scroll are picked up
  // too. Skipped under prefers-reduced-motion, where the CSS leaves everything
  // in its final state.
  const sectionRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const container = sectionRef.current;
    if (!container) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const supportsViewTimeline =
      typeof CSS !== "undefined" && CSS.supports("animation-timeline: view()");
    if (supportsViewTimeline) return;

    const all = () =>
      container.querySelectorAll<HTMLElement>(`.${styles.reveal}`);
    // No IntersectionObserver (very old browsers): just show everything, since
    // the fallback CSS has hidden it up front.
    if (!("IntersectionObserver" in window)) {
      all().forEach((el) => el.classList.add(styles.revealShown));
      return;
    }

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add(styles.revealShown);
            io.unobserve(entry.target);
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    let raf = 0;
    const scan = () => {
      raf = 0;
      all().forEach((el) => {
        if (!el.classList.contains(styles.revealShown)) io.observe(el);
      });
    };
    scan();
    const mo = new MutationObserver(() => {
      if (!raf) raf = requestAnimationFrame(scan);
    });
    mo.observe(container, { childList: true, subtree: true });
    return () => {
      io.disconnect();
      mo.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  const toggleCategory = (cat: string) => {
    setCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat],
    );
  };

  const toggleSupermarket = (slug: string) => {
    setSupermarkets((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug],
    );
  };

  const clearSearch = () => setRawQuery("");

  // The store filter chips, rendered in two chip rows: the mobile disclosure
  // (below lg) and the row under the categories (lg up). Duplicate keys across
  // the two lists are fine: each set has its own parent and only one is visible
  // per breakpoint. Slightly shorter from lg, like the category chips.
  const storeChips = (
    <>
      <button
        onClick={() => setSupermarkets([])}
        aria-pressed={supermarkets.length === 0}
        className={`inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border px-4 py-2 text-sm font-medium whitespace-nowrap transition lg:min-h-10 lg:py-1.5 ${
          supermarkets.length === 0
            ? "border-brand bg-brand text-white"
            : "border-transparent bg-muted text-foreground hover:bg-accent"
        }`}
      >
        {t("filter.all")}
      </button>
      {stores.map((store) => {
        const active = supermarkets.includes(store.slug);
        const brand = supermarketBrand(store.slug);
        return (
          <button
            key={store.slug}
            onClick={() => toggleSupermarket(store.slug)}
            aria-pressed={active}
            aria-label={store.name}
            style={
              active
                ? {
                    backgroundColor: brand.color,
                    borderColor: brand.color,
                    color: brand.foreground,
                  }
                : undefined
            }
            className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border py-1.5 pr-3.5 pl-1.5 text-sm font-medium whitespace-nowrap transition lg:min-h-10 lg:py-1 ${
              active
                ? "shadow-sm"
                : "border-transparent bg-muted text-foreground hover:bg-accent"
            }`}
          >
            {/* Logo is decorative here — the visible name is the chip's
                accessible label, so hide it from AT to avoid double-speak. */}
            <span aria-hidden="true" className="inline-flex">
              <SupermarketLogo supermarket={store} className="size-7" />
            </span>
            <span>{store.name}</span>
          </button>
        );
      })}
    </>
  );

  // The live count beside the title: how many deals the current view holds,
  // and, for the plain this-week view only, across how many stores (the stores
  // list is this week's stores with at least one deal). With a filter or a
  // search the store count would no longer match the number, so it says
  // "deze week" / "volgende week" instead.
  const countDetail =
    timeframe === "upcoming"
      ? t("offers.countNextWeek")
      : supermarkets.length === 0 && categories.length === 0 && !query && stores.length > 0
        ? t("offers.countStores", { s: stores.length })
        : t("offers.countThisWeek");

  return (
    <section ref={sectionRef}>
      {/* The mint band right under the top bar: the page title with the live
          count beside it, and the top deals. Full width; the content inside
          keeps the page's max width. */}
      <div className="border-b border-band-line bg-band text-band-foreground">
        <div className="mx-auto max-w-7xl px-3 sm:px-6">
          <header className="flex flex-col gap-3 pt-4 pb-4 sm:pt-5 sm:pb-5 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
            <div className="min-w-0">
              <h1 className="font-display text-[clamp(1.75rem,6.6vw,2.75rem)] leading-[1.05] font-[750] tracking-[-0.04em] text-balance [font-variation-settings:'opsz'_48]">
                {heading?.title ?? t("offers.title")}
              </h1>
              <p className="mt-1 text-[15px] text-band-muted sm:mt-1.5 sm:text-base">
                {heading?.subtitle ?? t("offers.subtitle")}
              </p>
              {/* When and where from: "Laatst bijgewerkt: <time>. Bron: ah.nl/bonus." */}
              {pageView && (updatedAt || intro) && (
                <p className="mt-1 text-sm text-band-muted">
                  {updatedAt && (
                    <>
                      {t("offers.updated")} <time dateTime={updatedAt}>{dateTimeLabel(updatedAt, locale)}</time>.{" "}
                    </>
                  )}
                  {intro &&
                    (source ? (
                      <>
                        {t("offers.source")}{" "}
                        <a href={source.href} rel="noopener" className="underline underline-offset-2">
                          {source.label}
                        </a>
                        .
                      </>
                    ) : (
                      t("offers.sourceStores")
                    ))}
                </p>
              )}
            </div>
            {/* Live count: the real total for this view (hidden until the first
                page resolves), on a small white card like the offer cards below:
                the number, with "Nu actief" and what it counts beside it. */}
            {total !== null && (
              <div className="flex shrink-0 items-center gap-3.5 self-start rounded-2xl bg-card px-4 py-3.5 text-card-foreground sm:gap-4 sm:px-5 sm:py-4 lg:self-auto">
                <p className="font-sans text-[28px] leading-none font-semibold tracking-[-0.01em] text-brand [font-variant-numeric:proportional-nums] sm:text-[32px] dark:text-brand-light">
                  {total.toLocaleString(locale === "en" ? "en-GB" : "nl-NL")}
                </p>
                <span aria-hidden className="h-9 w-px bg-border" />
                <p className="flex flex-col gap-1 text-[13px] leading-4 text-muted-foreground">
                  <span className="inline-flex items-center gap-2 font-semibold text-card-foreground">
                    <span aria-hidden className="size-2 rounded-full bg-[#1fa463] shadow-[0_0_0_3px_rgba(31,164,99,0.16)]" />
                    {t(timeframe === "upcoming" ? "offers.upcomingLabel" : "offers.liveLabel")}
                  </span>
                  <span>{countDetail}</span>
                </p>
              </div>
            )}
          </header>

          {/* Curated first impression: the biggest discounts for the current view.
              Reflects the active store/category filters (so it doesn't vanish while
              browsing) and collapses itself when there aren't enough real deals. */}
          {showHero && (
            <TopDealsHero
              // A fresh strip (scrolled to the start) when the week changes.
              key={timeframe}
              supermarkets={supermarkets}
              categories={categories}
              timeframe={timeframe}
              title={sectionTitles.hero}
              initial={
                timeframe === initialTimeframe &&
                sameList(categories, initialCategories) &&
                sameList(supermarkets, initialSupermarkets)
                  ? heroInitial
                  : undefined
              }
            />
          )}
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-3 pt-4 pb-8 sm:px-6 sm:pt-6 sm:pb-12">
      {/* Search + sort, category and store filters, and the results grid, at
          the full width of the page. */}
      <div ref={mainRef}>
        {/* Filter bar panel — sticky so the sort + category controls stay
            reachable while the grid scrolls beneath it. `top-0` because the app
            header (layout.tsx) is a normal-flow element that scrolls away with
            the page; if it's ever made sticky, offset this by its height. The
            document itself is the scroll container (no overflow:auto/hidden on
            any ancestor), so position:sticky resolves against the viewport. The
            panel's own opaque surface covers grid cards scrolling underneath,
            so no frosted backdrop is needed.

            From lg up: week + search + sort, then one scrolling row of
            categories and one of stores, so the docked bar stays low. On
            phones: week + stores toggle, search + sort, categories. */}
        <div
          ref={barRef}
          className={`${styles.panel} ${styles.reveal} ${styles.filterBar} sticky top-0 z-30 mb-4 flex flex-col gap-2.5 sm:mb-6`}
        >
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:gap-3">
            {/* Timeframe: this week vs. next week's ad. On phones it shares its
                row with the store-filter disclosure toggle (right); from lg the
                row wrapper drops out (contents) and it leads the search row. */}
            <div className="flex items-center justify-between gap-2 lg:contents">
              <div
                role="group"
                aria-label={t("timeframe.label")}
                className="flex shrink-0 self-start rounded-[14px] bg-muted p-1 text-sm lg:self-auto"
              >
                {TIMEFRAMES.map((tf) => (
                  <button
                    key={tf.value}
                    onClick={() => setTimeframe(tf.value)}
                    aria-pressed={timeframe === tf.value}
                    className={`inline-flex min-h-10 items-center rounded-[10px] px-3.5 py-1.5 font-medium whitespace-nowrap transition sm:px-[18px] lg:min-h-10 ${
                      timeframe === tf.value
                        ? "bg-brand font-semibold text-white"
                        : "text-foreground hover:bg-accent"
                    }`}
                  >
                    {t(tf.labelKey)}
                  </button>
                ))}
              </div>

              {/* Mobile store-filter toggle — hidden at lg, where the store row
                  under the categories shows the chips directly. Badge shows the
                  active store count. On phones a store icon stands in for the word and the chevron:
                  beside the week toggle "Winkels ▾" needs 357px, and a 390px
                  iPhone has 342, so it ran off the panel. The word stays in
                  the accessible name. */}
              {stores.length > 0 && (
                <button
                  type="button"
                  onClick={() => setStoresOpen((o) => !o)}
                  aria-expanded={storesOpen}
                  aria-controls="store-filter-mobile"
                  title={t("filter.stores")}
                  className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-muted px-3 py-1.5 text-sm font-medium text-foreground transition hover:bg-accent lg:hidden"
                >
                  <Store className="size-4 sm:hidden" aria-hidden />
                  <span className="sr-only sm:not-sr-only">{t("filter.stores")}</span>
                  {supermarkets.length > 0 && (
                    <span className="grid min-w-5 place-items-center rounded-full bg-brand px-1 text-xs font-semibold text-white tabular-nums">
                      {supermarkets.length}
                    </span>
                  )}
                  <ChevronDown
                    className={`hidden size-4 transition-transform sm:block ${storesOpen ? "rotate-180" : ""}`}
                    aria-hidden
                  />
                </button>
              )}
            </div>

            {/* Collapsible store chips (mobile only). Rendered when open as a
                horizontal scroll row; at lg+ the row under the categories
                carries them. */}
            {stores.length > 0 && storesOpen && (
              <ChipRow
                id="store-filter-mobile"
                label={t("filter.stores")}
                activeKey={supermarkets.join(",")}
                prevLabel={t("filter.prevStores")}
                nextLabel={t("filter.nextStores")}
                className="lg:hidden"
              >
                {storeChips}
              </ChipRow>
            )}

            {/* Search (debounced, Postgres FTS) + sort. Its own row on phones;
                from lg it joins the week toggle's row (contents). */}
            <div className="flex items-center gap-2 lg:contents">
              <div className="relative min-w-0 flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
                <input
                  type="text"
                  enterKeyHint="search"
                  value={rawQuery}
                  onChange={(e) => setRawQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") setQuery(rawQuery.trim());
                  }}
                  placeholder={t("search.placeholder")}
                  aria-label={t("search.placeholder")}
                  // text-base (16px) on mobile stops iOS Safari auto-zooming on
                  // focus; shrink to text-sm from lg up where the field is compact.
                  className="w-full rounded-[14px] border border-transparent bg-muted py-3 pr-10 pl-11 text-base text-foreground outline-none transition placeholder:text-muted-foreground focus:border-brand focus:ring-2 focus:ring-brand/25 lg:py-[11px] lg:text-[15px]"
                />
                {rawQuery && (
                  <button
                    type="button"
                    onClick={clearSearch}
                    aria-label={t("search.clear")}
                    className="absolute top-1/2 right-2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <X className="size-4" />
                  </button>
                )}
              </div>

              {/* Sort as a native <select>: a full-height touch target that opens
                  the OS picker on phones, and one compact control beside the
                  search on desktop (a row of four sort buttons took a line of
                  its own there). The icon from lg says what the menu does. */}
              <div className="relative max-w-[40%] shrink-0 lg:max-w-none">
                <ArrowDownUp
                  className="pointer-events-none absolute top-1/2 left-3.5 hidden size-4 -translate-y-1/2 text-muted-foreground lg:block"
                  aria-hidden
                />
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as OfferSort)}
                  aria-label={t("sort.label")}
                  className="w-full appearance-none rounded-[14px] border border-transparent bg-muted py-3 pr-9 pl-3.5 text-base font-medium text-foreground outline-none focus:border-brand focus:ring-2 focus:ring-brand/25 lg:py-[11px] lg:pl-10 lg:text-[15px]"
                >
                  {SORTS.map((s) => (
                    <option key={s.value} value={s.value}>
                      {/* A search on the default sort is ordered by relevance
                          (src/lib/queries/offers.ts), so it says so. */}
                      {s.value === "newest" && query ? t("sort.relevance") : t(s.labelKey)}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
              </div>
            </div>
          </div>

          {/* Category filter chips (multi-select; none selected = all), one
              row that scrolls sideways at every width so the docked bar stays
              low. Slightly shorter chips from lg, for mouse users. */}
          <ChipRow
            label={t("filter.categories")}
            activeKey={categories.join(",")}
            prevLabel={t("filter.prev")}
            nextLabel={t("filter.next")}
          >
            <button
              onClick={() => setCategories([])}
              aria-pressed={categories.length === 0}
              className={`inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border px-4 py-2 text-sm font-medium whitespace-nowrap transition lg:min-h-10 lg:py-1.5 ${
                categories.length === 0
                  ? "border-brand bg-brand text-white"
                  : "border-transparent bg-muted text-foreground hover:bg-accent"
              }`}
            >
              {t("filter.all")}
            </button>
            {orderedCategories.map((cat) => {
              const active = categories.includes(cat);
              return (
                <button
                  key={cat}
                  onClick={() => toggleCategory(cat)}
                  aria-pressed={active}
                  className={`inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border px-4 py-2 text-sm font-medium whitespace-nowrap transition lg:min-h-10 lg:py-1.5 ${
                    active
                      ? "border-brand bg-brand text-white"
                      : "border-transparent bg-muted text-foreground hover:bg-accent"
                  }`}
                >
                  {categoryLabel(cat, locale)}
                </button>
              );
            })}
          </ChipRow>

          {/* Store filter chips (multi-select; none selected = all), from lg
              up: one scrolling row under the categories. Below lg they sit
              behind the stores toggle above. */}
          {stores.length > 0 && (
            <ChipRow
              label={t("filter.stores")}
              activeKey={supermarkets.join(",")}
              prevLabel={t("filter.prevStores")}
              nextLabel={t("filter.nextStores")}
              className="hidden lg:block"
            >
              {storeChips}
            </ChipRow>
          )}
        </div>

        {/* Results panel — holds the loading skeletons, error/empty states, the
            offer grid, and the infinite-scroll footer. */}
        <div className={styles.reveal}>
          {/* Section heading, so the outline goes h1 → h2 → (card) h3: what
              the grid holds ("Alle 292 Albert Heijn aanbiedingen"). */}
          <h2 className="mb-3 text-[22px] leading-tight font-bold tracking-[-0.03em] sm:mb-4 sm:text-[27px]">
            {sectionTitles.results(total)}
          </h2>
          {isError ? (
            <div className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-8 text-center text-sm text-destructive">
              {t("offers.loadError")}
            </div>
          ) : !isPending && offers.length === 0 ? (
            <div className="px-4 py-12 text-center text-sm text-muted-foreground">
              <p>{emptyMessage}</p>
              {query && (
                <button
                  type="button"
                  onClick={clearSearch}
                  className="mt-3 rounded-md border px-3 py-1.5 text-sm text-foreground transition-colors hover:bg-accent"
                >
                  {t("search.clear")}
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-2 sm:gap-3 md:grid-cols-3 lg:grid-cols-4 lg:gap-4 xl:grid-cols-5">
              {isPending
                ? Array.from({ length: 8 }).map((_, i) => <OfferSkeleton key={i} />)
                : // Each card sits in a reveal wrapper (not the card itself) so
                  // the enter animation's transform can't clash with the card's
                  // own hover-lift transform. h-full keeps cards equal-height.
                  // The first row (up to 4 cards wide) loads its photos right
                  // away; the very first gets high priority when no top-deals
                  // strip sits above it. The rest stay lazy.
                  offers.map((offer, i) => (
                    <div key={offer.id} className={styles.reveal}>
                      <OfferCard
                        offer={offer}
                        imagePriority={i === 0 && !showHero ? "high" : i < FIRST_ROW ? "eager" : "lazy"}
                      />
                    </div>
                  ))}
            </div>
          )}

          {/* Infinite scroll footer: an invisible sentinel drives fetchNextPage,
              a spinner shows while the next page loads, and once everything is
              loaded a subtle end-of-list marker replaces them. */}
          {!isError && !isPending && offers.length > 0 && (
            <div className="mt-8">
              {hasNextPage ? (
                <>
                  <div ref={sentinelRef} aria-hidden className="h-px w-full" />
                  {isFetchingNextPage && (
                    <div className="flex justify-center py-6">
                      <Loader2
                        className="h-6 w-6 animate-spin text-muted-foreground"
                        aria-hidden
                      />
                    </div>
                  )}
                </>
              ) : (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  {t("offers.end")}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
      </div>
    </section>
  );
}
