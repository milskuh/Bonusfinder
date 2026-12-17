// src/components/offers/feed-handoff.ts
// When a filter change in the feed lands on another page (/ → /kaas, /kaas →
// /koffie), offers-feed.tsx lets the router render that page, so everything
// around the feed (H1 with the week, comparison table, figures, FAQ, links,
// tab title) is that page's own, as on a refresh. The new page's feed is a
// fresh instance; this hand-off lets it start where the old one left off:
// the same filters, search and sort (so the grid doesn't flash the page's
// default view first), the filter bar at the same spot on screen and the chip
// rows scrolled the same way. Browser-only module state: it is written just
// before a navigation and read by the next feed's first render, so the server
// render and hydration never see it.
import type { OfferSort, Timeframe } from "@/lib/validation/filters";

export interface FeedHandoff {
  /** The page path the old feed navigated to; only a feed on that path takes it. */
  path: string;
  /** When it was written (ms); an old one (a navigation that never landed) is ignored. */
  at: number;
  rawQuery: string;
  query: string;
  sort: OfferSort;
  timeframe: Timeframe;
  categories: string[];
  supermarkets: string[];
  /** The top-deals strip had been on screen, so it keeps its place (TopDealsHero keepPlace). */
  heroShown: boolean;
  /** Filled in as the old feed goes away (or when the navigation starts, as a fallback). */
  screen?: FeedScreen;
}

/** Where the feed sat on screen, to put the new page's feed in the same spot. */
export interface FeedScreen {
  /** Viewport top of the filter bar + grid block. */
  mainTop: number;
  /**
   * Height of the title block above it. The feed's title never shrinks while
   * you filter (useNoShrink), and neither does it across pages: at the top of
   * the page a shorter title would otherwise pull the bar up.
   */
  titleHeight: number;
  /** Horizontal scroll of each chip row, by its id. */
  rows: Record<string, number>;
  /** The docked bar had its search row slid away (data-hidden). */
  barHidden: boolean;
}

/** Long enough for a cold page render; a hand-off older than this is stale. */
const MAX_AGE_MS = 15_000;

let pending: FeedHandoff | null = null;

export function setFeedHandoff(handoff: FeedHandoff): void {
  pending = handoff;
}

/** The hand-off meant for a feed on `path`, if it is fresh. Doesn't consume it (see clearFeedHandoff). */
export function peekFeedHandoff(path: string, now = Date.now()): FeedHandoff | null {
  if (!pending || pending.path !== path || now - pending.at > MAX_AGE_MS) return null;
  return pending;
}

/** The hand-off still waiting for its page, if any (the old feed fills in `screen` on it). */
export function pendingFeedHandoff(): FeedHandoff | null {
  return pending;
}

/** Drop `handoff` once used (or every pending one, without an argument). */
export function clearFeedHandoff(handoff?: FeedHandoff | null): void {
  if (!handoff || pending === handoff) pending = null;
}

/**
 * How the feed moves the URL after a filter change. `targetPath` is the page
 * for the new filters (filterPath, "/" when there is none), `herePath` the
 * page the browser shows, `navigatingTo` the page a navigation started by the
 * feed is still on its way to (null when none is).
 *
 * - "rewrite": the same page, only the query string changes (search, sort,
 *   several stores or categories on "/"): rewrite the URL in place.
 * - "navigate": another page, or a change while a navigation is still on its
 *   way (going back to this page must cancel it, a new search term must reach
 *   it): let the router render the target.
 */
export function feedUrlAction(
  targetPath: string,
  herePath: string,
  navigatingTo: string | null,
): "rewrite" | "navigate" {
  return navigatingTo === null && targetPath === herePath ? "rewrite" : "navigate";
}
