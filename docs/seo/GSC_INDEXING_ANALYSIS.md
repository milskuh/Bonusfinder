# bonusfinder.nu: Search Console indexing analysis

Date: 10 December 2026. This file explains what the Search Console export shows and why. The tasks for Claude Code are in `GSC_INDEXING_TASKS.md`; the manual Search Console steps are in `GSC_MANUAL_STEPS.md`.

Sources:

- Search Console, Page indexing export (chart, critical issues, non-critical issues, metadata). Data runs from 11 September to 7 December 2026.
- Live check of bonusfinder.nu on 10 December 2026: robots.txt, sitemap.xml, every sitemap URL, all 216 store × category URLs, account pages, redirects and internal links.
- The 7 December SEO audit. IDs such as T1, T13, A1 and O7 refer to `SEO_AUDIT_RAPPORT.md` and `CLAUDE_CODE_TAKEN.md`.

## Summary

- **Google knows 90 URLs: 31 are indexed (34%) and 59 are not.** Search impressions are close to zero: 24 in 88 days, spread over 13 days.
- **The site went from 5 to 90 known URLs on 5 December.** For twelve weeks before that, Google knew 5 URLs (2 indexed). The jump fits a sitemap submission or a release around that date.
- **The export lists reasons, not URLs.** The URL matches below come from the live site and are likely, not confirmed. Export the URL list per reason to confirm (see `GSC_MANUAL_STEPS.md`).
- **The export describes an older version of the site.** Since 7 December, pagination, "volgende week" pages, a new robots.txt and redirects have gone live.
- **Three new problems will show up in the next reports:**
  - store × category pages with no offers sometimes return HTTP 500;
  - `/eieren` is in the sitemap but has `noindex`;
  - robots.txt blocks the account pages, so Google can't see their `noindex`.

## What the export says

| Reason in Search Console (NL) | English name | Source | Pages | Most likely URLs | Verdict |
| --- | --- | --- | --- | --- | --- |
| Gecrawld - momenteel niet geïndexeerd | Crawled – currently not indexed | Google systems | 37 | Store × category and category pages | Google's choice, not a technical block. The biggest bucket |
| Uitgesloten door tag noindex | Excluded by 'noindex' tag | Website | 18 | Thin store × category pages with `noindex, follow` (86 exist today), found through links on store and category pages | Mostly intended. Three problems around it (I1, I2) |
| Alternatieve pagina met correcte canonieke tag | Alternate page with proper canonical tag | Website | 3 | Before 7 December: account pages with a canonical to the homepage (T12), www URLs that returned 200 (T4), or `?q=`, `?sort=`, `?timeframe=` URLs | Intended. No action |
| Pagina met omleiding | Page with redirect | Website | 1 | www → bonusfinder.nu, http → https, or a trailing slash | Intended. No action |
| Pagina geïndexeerd zonder content (non-critical) | Page indexed without content | Website | 1 | Unknown. Candidates: `/favorites`, `/basket`, `/sign-in` (server HTML has 2 to 3 words of content) or `/mcp` | Find the URL first (I8) |

The 59 not-indexed pages add up: 37 + 18 + 3 + 1. The "indexed without content" page counts among the 31 indexed pages. Validation for all reasons is "Niet gestart" (not started).

The metadata line "Sitemap: Alle bekende pagina's" means the report covers every URL Google knows, not only sitemap URLs. If you filter on submitted pages, it shows how the sitemap is doing.

### Timeline

| Period | Not indexed | Indexed | Impressions |
| --- | --- | --- | --- |
| 11 to 13 Sep | – | – | 0 |
| 14 Sep to 4 Dec | 3 | 2 | 16 in total |
| 5 to 7 Dec | 59 | 31 | 8 in total |

On 7 December the sitemap had 146 URLs, while the report knew 90 URLs in total, including non-sitemap URLs such as noindex pages and alternates. So a large part of the sitemap hadn't been reported on yet.

## Live check, 10 December

### Sitemap: 293 URLs

| Type | URLs |
| --- | --- |
| Homepage | 1 |
| /aanbiedingen and /privacy | 2 |
| Store pages | 9 |
| Category pages | 24 |
| Store × category pages | 129 |
| "Volgende week" pages | 9 |
| Pagination (`?pagina=2` and up) | 119: 62 store, 44 category, 13 store × category |
| **Total** | **293** |

- Every sitemap URL returns 200 with a self-referencing canonical, with one exception.
- **`/eieren` is in the sitemap with `noindex, follow`.** It has 0 offers this week, and every page links to it from the navigation.
- **Pagination pages** each carry about 21 product cards and 200 words of main text on average. They have their own canonical and a title like "AH bonus deze week, pagina 2".
- **"Volgende week" pages:** on Thursday 10 December, 8 of the 9 had 0 offers and about 30 words. Only `/jumbo/volgende-week` had offers.

### Store × category: 216 URLs (9 stores × 24 categories)

- 129 are indexable and in the sitemap; 86 have `noindex, follow` and are not in the sitemap. The remaining one, `/gall-en-gall/huisdier`, returned 500.
- **Pages with 0 offers sometimes return HTTP 500.** In the first run, 9 URLs returned 500 twice in a row:
  - /dirk/vegetarisch
  - /plus/eieren
  - /plus/alcoholvrij
  - /gall-en-gall/vis
  - /gall-en-gall/brood-banket
  - /gall-en-gall/snacks-snoep
  - /gall-en-gall/baby-kind
  - /gall-en-gall/huishouden
  - /gall-en-gall/huisdier
- **What the 500s look like:**
  - In the later runs, 8 of the 9 returned 200 with `noindex` from the Vercel cache (`x-vercel-cache: HIT`).
  - `/gall-en-gall/huisdier` returned 500 on every uncached request (`x-vercel-cache: MISS`).
  - The response is Next.js's built-in 500 page.
  - All 9 have 0 offers this week.
  - On 7 December, impossible combinations like `/gall-en-gall/huisdier` still returned 200 (T13). This is a new regression.
- **Store and category pages link to noindex combinations:**
  - /albert-heijn links to 6, /plus to 4, /dirk to 2 and /vis to 6.
  - The homepage and /aanbiedingen don't.
  - No checked page linked to a URL that returned 500.

### Account pages

- `/sign-in`, `/sign-up`, `/favorites` and `/basket` now return 200 with `noindex, follow` and no canonical, so T12 is done.
- **robots.txt blocks all four**, so Googlebot never fetches them and never sees the `noindex`. A URL Google already knows stays in its last known state.
- The 7 December audit recommended both the `noindex` and the Disallow lines. Together they cancel each other out; that advice was wrong.

### Fixed since 7 December

- www.bonusfinder.nu and http:// redirect to https://bonusfinder.nu (T4).
- The homepage server-renders offers: 37 `h3` product headings in `<main>` (T1).
- robots.txt allows `/api/offers` and no longer has a `Host:` line (T3, T14).
- /albert-heijn has the week number and dates in the H1 (O3).
- Parameter URLs (`?q=`, `?sort=`, `?timeframe=`) have a canonical to the clean URL.
- A trailing slash redirects.

## Causes per reason

### Crawled – currently not indexed (37)

Google fetched these pages and decided not to index them. That's a quality and priority decision, not a block. Four causes are likely here.

1. **Overlap.** Every offer on /albert-heijn/groente also appears on /albert-heijn and on /groente. That gives three URLs with largely the same product cards and the same template text, and Google indexes one or two of them.
2. **Thin server HTML when Google crawled.** Before 7 December, pages carried 24 offers, the homepage 0, and the intro was a single generic sentence.
3. **Instability.** Store × category pages switch between indexable and noindex from week to week as offer counts change (T13). A page that keeps leaving the index doesn't build up signals.
4. **A new domain with almost no links.** Google indexes cautiously on new domains. This is the slowest factor to change; see the off-page plan.

The 119 pagination URLs and 9 empty "volgende week" pages added to the sitemap after this export will most likely end up in this bucket or in "Discovered – currently not indexed". They add low-value URLs while Google is still deciding how much of the site to index.

### Excluded by 'noindex' tag (18)

This is by design: store × category pages with few offers get `noindex, follow`. Google finds them through the links on store and category pages, and the count will keep growing toward 86. That's harmless in itself. Three problems sit around it:

- `/eieren` is in the sitemap and has `noindex`. The sitemap and the page use different rules or different moments.
- The noindex decision depends on this week's offer count, so pages move in and out of the index (T13).
- Combinations that can't exist, such as Gall & Gall × huisdier, should return 404. They return 200 or 500 instead.

### Alternate page with proper canonical tag (3) and page with redirect (1)

Both are intended behaviour. Most likely the 3 alternates are account pages that had a canonical to the homepage on 7 December, or www URLs that returned 200 before the redirect went live. Search Console will reclassify them as redirects or as blocked by robots.txt. No action is needed beyond keeping internal links on the canonical, https, non-www URL.

### Page indexed without content (1)

Google indexed a URL but read no content from it. The candidates fit the live check:

- `/favorites`, `/basket`, `/sign-in` or `/sign-up`. Their server HTML holds 2 to 3 words, because the content renders in the browser after login. If one was indexed before it got `noindex`, robots.txt now stops Google from dropping it.
- `/mcp`, which is an API endpoint and not a page.

Find the URL in Search Console before changing anything (I8).

## What happens without changes

- A "Server error (5xx)" reason appears for the store × category pages that fail. Repeated 5xx responses make Googlebot crawl the whole site more slowly.
- `/eieren` gets reported as a submitted page with `noindex`.
- Most of the 119 pagination URLs and the empty "volgende week" pages land in the not-indexed buckets.
- Store × category pages keep moving in and out of the index every week.
