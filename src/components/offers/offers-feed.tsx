"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowDownUp, ChevronDown, Loader2, Search, X } from "lucide-react";
import { useOffers, type OffersResponse } from "@/hooks/use-offers";
import {
  clearFeedHandoff,
  feedUrlAction,
  peekFeedHandoff,
  pendingFeedHandoff,
  setFeedHandoff,
  type FeedHandoff,
  type FeedScreen,
} from "./feed-handoff";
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

/**
 * Gives an element a min-height that only ratchets up, so content that gets
 * shorter (a title that now fits one line) doesn't pull the page up under the
 * reader. Reset when the element's width changes (rotation, resize), since
 * wrapping depends on it. A min-height already set when it starts (by the
 * hand-off from the previous page's feed) is kept rather than reset.
 */
function useNoShrink(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const from = parseFloat(el.style.minHeight) || 0;
    let width = from ? el.offsetWidth : 0;
    let max = from;
    const ro = new ResizeObserver(() => {
      if (el.offsetWidth !== width) {
        width = el.offsetWidth;
        max = 0;
        el.style.minHeight = "";
      }
      if (el.offsetHeight > max) {
        max = el.offsetHeight;
        el.style.minHeight = `${max}px`;
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
}

/** How long a press in the filter bar keeps the results in place (see holdFeed). */
const HOLD_MS = 5000;

/**
 * A number per result set (its first page object). Cards are keyed by it as
 * well as by offer id, so a new filter's results replace the old cards rather
 * than moving the ones that appear in both: moved cards count as layout
 * shifts, newly inserted ones don't. Loading more pages keeps the same first
 * page, so infinite scroll never remounts what's already there.
 */
const resultSetIds = new WeakMap<object, number>();
let lastResultSetId = 0;
function resultSetId(firstPage: object | undefined): number {
  if (!firstPage) return 0;
  let id = resultSetIds.get(firstPage);
  if (id === undefined) {
    id = ++lastResultSetId;
    resultSetIds.set(firstPage, id);
  }
  return id;
}

/**
 * Where the feed sits on screen, for the next page's feed to take over
 * (feed-handoff.ts). Undefined when the block is detached or hidden.
 */
function measureFeedScreen(
  main: HTMLElement | null,
  bar: HTMLElement | null,
  title: HTMLElement | null,
): FeedScreen | undefined {
  if (!main?.isConnected || !bar) return undefined;
  const rect = main.getBoundingClientRect();
  if (rect.height === 0) return undefined;
  const rows: Record<string, number> = {};
  bar.querySelectorAll<HTMLElement>('[role="group"][id]').forEach((row) => {
    rows[row.id] = row.scrollLeft;
  });
  return {
    mainTop: rect.top,
    titleHeight: title?.offsetHeight ?? 0,
    rows,
    barHidden: bar.hasAttribute("data-hidden"),
  };
}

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
  const router = useRouter();
  const pathname = usePathname();
  // Filter chips read alphabetically in whichever language is active.
  const orderedCategories = useMemo(() => sortCategoriesByLabel(locale), [locale]);
  // Set when a filter change in another page's feed brought you here
  // (feed-handoff.ts): this feed starts with that feed's filters, search and
  // sort, so the grid goes on showing what you picked instead of flashing
  // this page's default view. Only ever set in the browser by a navigation,
  // so the server render and hydration see the props alone.
  const [handoff] = useState(() =>
    peekFeedHandoff(filterPath(initialSupermarkets, initialCategories, initialTimeframe) ?? "/"),
  );
  const [sort, setSort] = useState<OfferSort>(handoff?.sort ?? "newest");
  const [timeframe, setTimeframe] = useState<Timeframe>(handoff?.timeframe ?? initialTimeframe);
  // Props are identical on the server and the client, so seeding state from them
  // can't cause a hydration mismatch (unlike reading the URL during render).
  const [categories, setCategories] = useState<string[]>(handoff?.categories ?? initialCategories);
  const [supermarkets, setSupermarkets] = useState<string[]>(handoff?.supermarkets ?? initialSupermarkets);
  // The stores to offer as chips: only those with active offers (empty until
  // loaded). While they load the row already holds its place (just "Alle"), so
  // the filter bar doesn't grow a row after first paint; a failed or empty
  // answer drops the row and the feed still works.
  const { data: stores = [], isPending: storesPending } = useSupermarkets();
  const showStoreRow = storesPending || stores.length > 0;
  // Set once the top-deals strip has been on screen. From then on the strip
  // keeps its place when a filter has too few deals of its own (see
  // TopDealsHero), so the filter bar under it doesn't jump up and down.
  const [heroShown, setHeroShown] = useState(handoff?.heroShown ?? false);
  const onHeroShown = useCallback(() => setHeroShown(true), []);
  // `rawQuery` mirrors the input on every keystroke; `query` is the debounced
  // term that actually drives the fetch + URL, so we don't fire a request per
  // keystroke.
  const [rawQuery, setRawQuery] = useState(handoff?.rawQuery ?? "");
  const [query, setQuery] = useState(handoff?.query ?? "");
  const firstSyncRef = useRef(true);

  // Hydrate the active filters from the URL's query once, so a shared/refreshed
  // link keeps its search term, sort and week. A single store/category comes
  // from the path (the page passes it in as props); the supermarkets/categories
  // params still work for multi-select views and old links. Read post-mount (not
  // a lazy initializer) to avoid an SSR vs. client hydration mismatch. Multi-value
  // params are comma-separated, matching parseOfferFilters on the server.
  // Not after a hand-off: the state already is what the URL says.
  useEffect(() => {
    if (handoff) return;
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
  }, [handoff]);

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

  // A hand-off this feed wrote for the page it is navigating to (see below),
  // and that page's path while the navigation is on its way.
  const handoffRef = useRef<FeedHandoff | null>(null);
  const navigatingToRef = useRef<string | null>(null);
  // The search box and the top-deals strip change without a new URL, so a
  // hand-off already written follows them until the next page's feed reads it.
  const liveRef = useRef({ rawQuery, heroShown });
  useEffect(() => {
    liveRef.current = { rawQuery, heroShown };
    const h = handoffRef.current;
    if (h && pendingFeedHandoff() === h) {
      h.rawQuery = rawQuery;
      h.heroShown = heroShown;
    }
  }, [rawQuery, heroShown]);
  // The navigation has landed (normally in a new feed, which starts with fresh
  // refs; this covers one that kept this feed): nothing is pending any more.
  useEffect(() => {
    navigatingToRef.current = null;
    clearFeedHandoff();
  }, [pathname]);

  // Mirror the active filters to the URL so a filtered view is shareable and
  // survives refresh. The infinite query resets on its own because these are
  // part of its query key.
  //
  // One store and/or one category become a clean path (/albert-heijn,
  // /alcohol, /albert-heijn/alcohol: the pages that render the same feed on a
  // refresh); several stores or categories fall back to ?supermarkets= /
  // ?categories= on "/". Search, week and sort stay query parameters: they
  // reorder or narrow the same page rather than make a new one, so they only
  // rewrite the URL (the history API, which avoids forcing the Suspense
  // boundary that useSearchParams would require). A new path is another page,
  // with its own title, comparison table, figures and FAQ around the feed, so
  // the router renders it, as on a refresh (feedUrlAction). Skip the initial
  // mount so we don't rewrite the URL before hydration.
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
    const targetPath = path ?? "/";
    const target = `${targetPath}${qs ? `?${qs}` : ""}`;
    const here = window.location.pathname;
    if (feedUrlAction(targetPath, here, navigatingToRef.current) === "rewrite") {
      if (target !== here + window.location.search) {
        window.history.replaceState(window.history.state, "", target);
      }
      return;
    }
    // Another page. This feed already shows the new offers; the page around
    // it follows when the router has it (from the ISR cache, usually within
    // 100 ms), and that page's feed takes over from this one (feed-handoff.ts).
    // replace, not push: filter changes don't pile up behind the back button,
    // as before.
    if (targetPath === here) {
      // Back to this page while a navigation is on its way: this replace
      // cancels it, and this feed stays.
      navigatingToRef.current = null;
      handoffRef.current = null;
      clearFeedHandoff();
    } else {
      navigatingToRef.current = targetPath;
      const handoff: FeedHandoff = {
        path: targetPath,
        at: Date.now(),
        ...liveRef.current,
        query,
        sort,
        timeframe,
        categories,
        supermarkets,
        screen: measureFeedScreen(mainRef.current, barRef.current, titleRef.current),
      };
      handoffRef.current = handoff;
      setFeedHandoff(handoff);
    }
    router.replace(target, { scroll: false });
  }, [query, categories, supermarkets, timeframe, sort, startPage, router]);

  // The docked filter bar on phones and tablets (below lg). It is sticky like
  // on desktop, but with a negative `top`: the week toggle (its first row)
  // stays above the screen edge while it is docked, so the docked bar starts
  // at the search row. While you scroll down through the offers the search +
  // sort row slides up out of sight too (data-hidden), leaving only the store
  // and category rows; any scroll up brings it back. That keeps the docked bar
  // at about a sixth of a 375×667 screen while reading, a quarter at most.
  // The two offsets are measured from the rows themselves (CSS variables, read
  // by offers-feed.module.css), so they follow font size and wrapping. Set as
  // attributes and variables rather than state, so scrolling never re-renders
  // the feed.
  const mainRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  // The title block in the mint band (never shrinks: useNoShrink below).
  const titleRef = useRef<HTMLElement | null>(null);
  const weekRef = useRef<HTMLDivElement | null>(null);
  const searchRowRef = useRef<HTMLDivElement | null>(null);
  const headRef = useRef<HTMLDivElement | null>(null);
  // Last scroll position the auto-hide saw; the filter-change scroll below
  // updates it so its own jump doesn't count as the reader scrolling.
  const lastScrollYRef = useRef(0);
  useEffect(() => {
    const bar = barRef.current;
    const week = weekRef.current;
    const search = searchRowRef.current;
    const head = headRef.current;
    if (!bar || !week || !search || !head) return;
    const measure = () => {
      // offsetTop is relative to the bar (sticky makes it the offset parent).
      const next = head.nextElementSibling as HTMLElement | null;
      bar.style.setProperty("--bar-week", `${search.offsetTop - week.offsetTop}px`);
      if (next) bar.style.setProperty("--bar-search", `${next.offsetTop - search.offsetTop}px`);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(bar);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const bar = barRef.current;
    const main = mainRef.current;
    if (!bar || !main) return;
    lastScrollYRef.current = window.scrollY;
    let raf = 0;
    const update = () => {
      raf = 0;
      const y = window.scrollY;
      // Ignore jitter (and iOS bounce) below a few pixels.
      if (Math.abs(y - lastScrollYRef.current) < 8) return;
      const down = y > lastScrollYRef.current;
      lastScrollYRef.current = y;
      const typing =
        document.activeElement instanceof HTMLInputElement && bar.contains(document.activeElement);
      // Docked: the bar has reached its sticky `top` (negative below lg).
      const docked = main.getBoundingClientRect().top <= parseFloat(getComputedStyle(bar).top) + 1;
      bar.toggleAttribute("data-hidden", down && docked && !typing);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    // Tabbing into the hidden search row brings it back; a tap on a chip
    // (which focuses it in some browsers) doesn't.
    const show = (e: FocusEvent) => {
      if (e.target instanceof Element && e.target.matches(":focus-visible")) {
        bar.removeAttribute("data-hidden");
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    bar.addEventListener("focusin", show);
    return () => {
      window.removeEventListener("scroll", onScroll);
      bar.removeEventListener("focusin", show);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  // When the active filters change while the bar is docked (you're down in
  // the grid), go back to where the results start, with the bar exactly where
  // it was on screen and the new offers right under it. Without this,
  // switching filters deep in the infinite list strands you at the bottom of
  // the new (often shorter) result set, and the scroll check below would load
  // page after page to reach that stale depth.
  //
  // Above that point (title, top deals) the bar stays where it was on screen.
  // The mint band above it changes with the filter: the title can gain a line
  // ("Supermarktaanbiedingen" -> a longer category title), and the top deals
  // arrive a moment later, taller or shorter than the ones before (or than
  // their placeholders). So a press in the bar holds the results block (which
  // never sticks) where it sat on screen, for a few seconds: the filter change
  // and every change in the band's height after it scroll the page back by
  // however much the block moved. The browser's own scroll anchoring may
  // already have done that (the band is left out of it, so it holds on to
  // this block), so only what is left is made up, never the same change
  // twice. Scrolling yourself ends the hold; if you scrolled between the press
  // and the filter change, that change is made up by how much the block moved
  // in the document instead, so your scrolling isn't undone. Instant jumps, in
  // a layout effect or a resize observer, so the moved block is never painted.
  //
  // The layout effect skips the first mount to keep back-navigation scroll,
  // except after a hand-off (feed-handoff.ts): then the new page's feed takes
  // the old one's place on screen and holds it there while its band settles,
  // so only the page around it changes.
  const bandRef = useRef<HTMLDivElement | null>(null);
  const holdRef = useRef<{ top: number; offset: number; at: number; scrolled: boolean } | null>(null);
  const holdFeed = useCallback(() => {
    const main = mainRef.current;
    if (!main) return;
    const top = main.getBoundingClientRect().top;
    holdRef.current = { top, offset: top + window.scrollY, at: Date.now(), scrolled: false };
  }, []);
  useEffect(() => {
    const main = mainRef.current;
    const band = bandRef.current;
    if (!main || !band) return;
    const held = () => {
      const h = holdRef.current;
      return h && !h.scrolled && Date.now() - h.at < HOLD_MS ? h : null;
    };
    // The page's own corrections (and the browser's) leave the block where it
    // was held, so a scroll that moved it is yours.
    const onScroll = () => {
      const h = held();
      if (h && Math.abs(main.getBoundingClientRect().top - h.top) >= 1) h.scrolled = true;
    };
    const ro = new ResizeObserver(() => {
      const h = held();
      if (!h) return;
      const moved = main.getBoundingClientRect().top - h.top;
      if (Math.abs(moved) < 1) return;
      window.scrollTo({ top: window.scrollY + moved, behavior: "instant" });
      lastScrollYRef.current = window.scrollY;
    });
    window.addEventListener("scroll", onScroll, { passive: true });
    ro.observe(band);
    return () => {
      window.removeEventListener("scroll", onScroll);
      ro.disconnect();
    };
  }, []);
  // As this feed goes away for the page it navigated to, note where it sat on
  // screen at that moment (you may have scrolled since the navigation began).
  // Layout cleanups run before React removes the old page from the document.
  useLayoutEffect(() => {
    const main = mainRef.current;
    const bar = barRef.current;
    const title = titleRef.current;
    return () => {
      const h = handoffRef.current;
      if (h && pendingFeedHandoff() === h) h.screen = measureFeedScreen(main, bar, title) ?? h.screen;
    };
  }, []);
  const firstScrollRef = useRef(true);
  useLayoutEffect(() => {
    if (firstScrollRef.current) {
      firstScrollRef.current = false;
      const screen = handoff?.screen;
      const main = mainRef.current;
      const bar = barRef.current;
      if (!screen || !main || !bar) return;
      // The docked bar's search row first (a translate, so no layout change),
      // before anything forces a style pass that would animate it.
      bar.toggleAttribute("data-hidden", screen.barHidden);
      // The title keeps at least the old one's height (useNoShrink picks it up).
      const title = titleRef.current;
      if (title && screen.titleHeight > 0) title.style.minHeight = `${screen.titleHeight}px`;
      for (const [id, left] of Object.entries(screen.rows)) {
        const row = document.getElementById(id);
        if (row && bar.contains(row)) row.scrollLeft = left;
      }
      let shift = main.getBoundingClientRect().top - screen.mainTop;
      // Near the top of the page, less above the feed (the home page has no
      // breadcrumb) can't be made up by scrolling: the title block takes the
      // rest, as it does within a page.
      const short = -(window.scrollY + shift);
      if (short >= 1 && title) {
        title.style.minHeight = `${title.offsetHeight + short}px`;
        shift += short;
      }
      if (Math.abs(shift) >= 1) window.scrollTo({ top: window.scrollY + shift, behavior: "instant" });
      lastScrollYRef.current = window.scrollY;
      holdFeed();
      return;
    }
    const main = mainRef.current;
    const bar = barRef.current;
    if (!main || !bar) return;
    const stickyTop = parseFloat(getComputedStyle(bar).top) || 0;
    const top = main.getBoundingClientRect().top;
    const hold = holdRef.current;
    if (top < stickyTop) {
      holdRef.current = null;
      window.scrollTo({ top: window.scrollY + top - stickyTop, behavior: "instant" });
      lastScrollYRef.current = window.scrollY;
    } else if (hold && Date.now() - hold.at < HOLD_MS) {
      const moved = hold.scrolled ? top + window.scrollY - hold.offset : top - hold.top;
      if (Math.abs(moved) >= 1) {
        window.scrollTo({ top: window.scrollY + moved, behavior: "instant" });
        lastScrollYRef.current = window.scrollY;
      }
      // Held from here while the band settles for the new filter.
      holdFeed();
    }
  }, [query, sort, timeframe, categories, supermarkets, handoff, holdFeed]);

  const {
    data,
    isPending,
    isError,
    isPlaceholderData,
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
      // A filter change keeps the previous offers on screen (dimmed) until the
      // new ones arrive, instead of dropping to skeletons: the page keeps its
      // length, so nothing under or around the grid jumps.
      keepPrevious: true,
    },
  );
  // Showing the previous filter's offers while the new ones load.
  const stale = isPlaceholderData;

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
  // The strip's heading when a category has too few deals of its own and the
  // strip falls back to the store's top deals (see TopDealsHero).
  const fallbackHeroTitle = feedSectionTitles({
    supermarkets,
    categories: [],
    locale,
    timeframe,
    week: null,
    query,
  }).hero;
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
  const setId = resultSetId(data?.pages[0]);
  // The results heading ("Alle 292 Albert Heijn aanbiedingen"). While the
  // previous filter's offers stand in, it keeps the previous heading: the new
  // filter's name with the old count would be wrong, and without a count it
  // reads oddly ("resultaten voor …").
  const liveResultsHeading = sectionTitles.results(total);
  const [shownResultsHeading, setShownResultsHeading] = useState(liveResultsHeading);
  if (!stale && liveResultsHeading !== shownResultsHeading) setShownResultsHeading(liveResultsHeading);
  const resultsHeading = stale ? shownResultsHeading : liveResultsHeading;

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
  // isFetchingNextPage change (also when the sentinel (un)mounts). Not while
  // the previous filter's offers stand in for a new one: their "next page"
  // belongs to the old filter.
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
    if (!el || !hasNextPage || isFetchingNextPage || stale) return;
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
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, stale]);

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

  // The store filter chips, one row at every width. Below lg each store is just
  // its square logo tile (the same tiles as on the offer cards), with a clear
  // green frame when selected, so all nine fit a short swipe; from lg the chip
  // also carries the store's name and takes the store's own colour when
  // selected, as before.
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
            // The store's own colours for the selected chip from lg (custom
            // properties, so the phone tile can stay brand green).
            style={{ "--store-bg": brand.color, "--store-fg": brand.foreground } as CSSProperties}
            className={`inline-flex size-11 shrink-0 items-center justify-center rounded-xl border-2 text-sm font-medium whitespace-nowrap transition lg:size-auto lg:min-h-10 lg:justify-start lg:gap-2 lg:border lg:py-1 lg:pr-3.5 lg:pl-1.5 ${
              active
                ? "border-brand bg-brand shadow-sm lg:border-[var(--store-bg)] lg:bg-[var(--store-bg)] lg:text-[var(--store-fg)]"
                : "border-transparent bg-muted text-foreground hover:bg-accent"
            }`}
          >
            {/* Logo is decorative here: the chip's accessible name is the
                store's name (aria-label), so hide it from AT to avoid double-speak. */}
            <span aria-hidden="true" className="inline-flex">
              <SupermarketLogo supermarket={store} className="size-9 lg:size-7" />
            </span>
            <span aria-hidden="true" className="hidden lg:inline">
              {store.name}
            </span>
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

  // The title block and the results heading never shrink while you filter: a
  // shorter title, the "Laatst bijgewerkt" line dropping out after a filter
  // change, or a results heading that fits on one line instead of two would
  // otherwise pull everything below up by a line (and push it down again).
  // (titleRef is declared with the other layout refs above.)
  const resultsHeadingRef = useRef<HTMLHeadingElement | null>(null);
  useNoShrink(titleRef);
  useNoShrink(resultsHeadingRef);

  return (
    <section>
      {/* The mint band right under the top bar: the page title with the live
          count beside it, and the top deals. Full width; the content inside
          keeps the page's max width.

          Left out of the browser's scroll anchoring (overflow-anchor), as is
          the breadcrumb band above it on landing pages. Otherwise, scrolled
          partway into the band, the browser keeps whatever text is at the top
          of the screen in place: the title, which changes with the filter
          and sits centred in its no-shrink block, so a shorter title moved
          down inside it and the page scrolled along, pulling the filter bar up
          by as much (59 px from "Kaas aanbiedingen in week …" back to
          "Supermarktaanbiedingen"). Without the band, the browser holds on to
          the filter bar or the grid instead, which is what should stay put
          when the title or top deals change (holdFeed above does the same
          where the browser doesn't, near the top of the page). */}
      <div ref={bandRef} className="border-b border-band-line bg-band text-band-foreground [overflow-anchor:none]">
        <div className="mx-auto max-w-7xl px-3 sm:px-6">
          <header ref={titleRef} className="flex flex-col gap-3 pt-4 pb-4 sm:pt-5 sm:pb-5 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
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
              // From lg the card sits at the right of the title; a fixed
              // minimum width (the widest label, "aanbiedingen volgende week")
              // stops it sliding sideways as the number changes, and the
              // number's own minimum width keeps the text beside it in place. Faded while
              // the number still belongs to the previous filter.
              <div
                aria-busy={stale || undefined}
                className={`flex shrink-0 items-center gap-3.5 self-start rounded-2xl bg-card px-4 py-3.5 text-card-foreground sm:gap-4 sm:px-5 sm:py-4 lg:min-w-[22.5rem] lg:self-auto ${styles.results} ${stale ? styles.resultsStale : ""}`}
              >
                <p className="font-sans text-[28px] leading-none font-semibold tracking-[-0.01em] text-brand lg:min-w-[4.8ch] lg:text-right [font-variant-numeric:proportional-nums] sm:text-[32px] dark:text-brand-light">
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
              browsing) and collapses itself when there aren't enough real deals,
              unless it was already on screen (keepPlace). */}
          {showHero && (
            <TopDealsHero
              supermarkets={supermarkets}
              categories={categories}
              timeframe={timeframe}
              title={sectionTitles.hero}
              fallbackTitle={fallbackHeroTitle}
              keepPlace={heroShown}
              onShown={onHeroShown}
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
        {/* Filter bar panel — sticky so the filters stay reachable while the
            grid scrolls beneath it. The app header (layout.tsx) is a
            normal-flow element that scrolls away with the page, so the bar
            docks at the top edge: `top: 0` from lg, and a negative top below
            lg that keeps the week toggle just above the edge (see
            offers-feed.module.css and the auto-hide effect above). The
            document itself is the scroll container (no overflow:auto/hidden on
            any ancestor), so position:sticky resolves against the viewport. The
            panel's own opaque surface covers grid cards scrolling underneath,
            so no frosted backdrop is needed.

            From lg up: week + search + sort in one row, then one scrolling row
            of categories and one of stores (order-last). On phones: week,
            search + sort, stores, categories. */}
        <div
          ref={barRef}
          onPointerDownCapture={holdFeed}
          onKeyDownCapture={holdFeed}
          className={`${styles.panel} ${styles.filterBar} sticky z-30 mb-4 flex flex-col gap-2 sm:mb-6 sm:gap-2.5`}
        >
          <div ref={headRef} className="flex flex-col gap-2 sm:gap-2.5 lg:flex-row lg:items-center lg:gap-3">
            {/* Timeframe: this week vs. next week's ad. Its own row on phones;
                from lg it leads the search row. */}
            <div
              ref={weekRef}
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

            {/* Search (debounced, Postgres FTS) + sort. Its own row on phones;
                from lg it joins the week toggle's row (contents). */}
            <div ref={searchRowRef} className="flex items-center gap-2 lg:contents">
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
                  className="w-full rounded-[14px] border border-transparent bg-muted py-3 pr-12 pl-11 text-base text-foreground outline-none transition placeholder:text-muted-foreground focus:border-brand focus:ring-2 focus:ring-brand/25 lg:py-[11px] lg:text-[15px]"
                />
                {/* Clear: a 40×40 hit area holding a round mint button with a
                    green outline, so it stands out on the grey field (the
                    outline clears 3:1 against it in both themes). */}
                {rawQuery && (
                  <button
                    type="button"
                    onClick={clearSearch}
                    aria-label={t("search.clear")}
                    className="group absolute top-1/2 right-1 grid size-10 -translate-y-1/2 place-items-center rounded-full outline-none"
                  >
                    <span className={`${styles.clearButton} grid size-7 place-items-center rounded-full`}>
                      <X className="size-4" strokeWidth={2.5} aria-hidden />
                    </span>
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

          {/* Store filter chips (multi-select; none selected = all): one
              scrolling row at every width, with a fade on the side that has
              more. Above the categories on phones; under them from lg
              (order-last), as before. */}
          {showStoreRow && (
            <ChipRow
              id="store-filter"
              label={t("filter.stores")}
              activeKey={supermarkets.join(",")}
              prevLabel={t("filter.prevStores")}
              nextLabel={t("filter.nextStores")}
              className="lg:order-last"
            >
              {storeChips}
            </ChipRow>
          )}

          {/* Category filter chips (multi-select; none selected = all), one
              row that scrolls sideways at every width so the docked bar stays
              low. Slightly shorter chips from lg, for mouse users. */}
          <ChipRow
            id="category-filter"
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
        </div>

        {/* Results panel — holds the loading skeletons, error/empty states, the
            offer grid, and the infinite-scroll footer. No fade-in on it or on
            the cards: a scroll-driven reveal left the first screen of offers
            half transparent until you scrolled (UX-01). */}
        <div>
          {/* Heading + grid are at least a screen tall, so a filter with few
              offers doesn't pull the end-of-list line and the page footer up
              into view (and push them out again on the next filter). */}
          <div className="min-h-svh">
          {/* Section heading, so the outline goes h1 → h2 → (card) h3: what
              the grid holds ("Alle 292 Albert Heijn aanbiedingen"). */}
          <h2 ref={resultsHeadingRef} className="mb-3 text-[22px] max-sm:min-h-[2lh] leading-tight font-bold tracking-[-0.03em] sm:mb-4 sm:text-[27px]">
            {resultsHeading}
          </h2>
          {isError ? (
            <div className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-8 text-center text-sm text-destructive">
              {t("offers.loadError")}
            </div>
          ) : !isPending && offers.length === 0 ? (
            // Own keys for the empty state and the grid: React then swaps the
            // node instead of restyling one, which browsers count as a shift.
            <div key="empty" className="px-4 py-12 text-center text-sm text-muted-foreground">
              <p>{emptyMessage}</p>
              {query && (
                <button
                  type="button"
                  onClick={clearSearch}
                  className={`${styles.clearButton} mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-full py-2 pr-4 pl-3 text-sm font-semibold`}
                >
                  <X className="size-4" strokeWidth={2.5} aria-hidden />
                  {t("search.clear")}
                </button>
              )}
            </div>
          ) : (
            // Dimmed while the previous filter's offers stand in for the new
            // ones (keepPrevious), so the page keeps its length meanwhile.
            <div
              key="grid"
              aria-busy={stale || undefined}
              className={`grid grid-cols-2 gap-2.5 sm:grid-cols-2 sm:gap-3 md:grid-cols-3 lg:grid-cols-4 lg:gap-4 xl:grid-cols-5 ${styles.results} ${stale ? styles.resultsStale : ""}`}
            >
              {isPending
                ? Array.from({ length: 8 }).map((_, i) => <OfferSkeleton key={i} />)
                : // The card's own h-full keeps cards equal-height in a row.
                  // The first row (up to 4 cards wide) loads its photos right
                  // away; the very first gets high priority when no top-deals
                  // strip sits above it. The rest stay lazy.
                  offers.map((offer, i) => (
                    <OfferCard
                      key={`${setId}:${offer.id}`}
                      offer={offer}
                      imagePriority={i === 0 && !showHero ? "high" : i < FIRST_ROW ? "eager" : "lazy"}
                    />
                  ))}
            </div>
          )}
          </div>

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
