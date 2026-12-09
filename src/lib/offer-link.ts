// The link a deal card opens: the offer's own page at its store.
//
// A product is shared by every store that sells it (one Product per match key),
// so Product.url holds whichever store's link was scraped last, and stores that
// send no link per offer (AH, DekaMarkt) would show another store's page. Each
// offer therefore keeps its own link (Offer.url). Offers scraped before that
// column existed fall back to Product.url, but only when it points at the
// offer's own store.

/** Web domains of each store's pages, by Supermarket.slug. */
const STORE_DOMAINS: Record<string, string[]> = {
  ah: ["ah.nl"],
  aldi: ["aldi.nl"],
  dekamarkt: ["dekamarkt.nl"],
  dirk: ["dirk.nl"],
  gall: ["gall.nl"],
  hoogvliet: ["hoogvliet.nl", "hoogvliet.com"],
  jumbo: ["jumbo.com"],
  lidl: ["lidl.nl"],
  plus: ["plus.nl"],
  vomar: ["vomar.nl"],
};

/** The URL if it is http(s), else null (scraped data must not become a javascript: link). */
export function safeHref(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const { protocol } = new URL(url);
    return protocol === "https:" || protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

/** True when the URL is on one of the store's own domains. */
export function isStoreUrl(url: string, storeSlug: string): boolean {
  const host = new URL(url).hostname.toLowerCase();
  return (STORE_DOMAINS[storeSlug] ?? []).some((d) => host === d || host.endsWith(`.${d}`));
}

export interface LinkableOffer {
  url?: string | null;
  supermarket: { slug: string };
  product: { url: string | null };
}

/** The offer's own store page, or null when there is none to link to. */
export function offerHref(offer: LinkableOffer): string | null {
  const own = safeHref(offer.url);
  if (own) return own;
  const shared = safeHref(offer.product.url);
  return shared && isStoreUrl(shared, offer.supermarket.slug) ? shared : null;
}
