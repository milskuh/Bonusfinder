# bonusfinder.nu: indexing fixes for Claude Code

This is the work instruction. The evidence is in `GSC_INDEXING_ANALYSIS.md`, next to this file. Task IDs I0 to I8 are new. IDs such as T13, A1 and G1 refer to the earlier audit in `CLAUDE_CODE_TAKEN.md` and `SEO_AUDIT_RAPPORT.md`.

## Rules

1. **Show your plan first.** Per task: which files you'll change and how. Wait for approval before writing code.
2. **One task per branch** (`seo/I1-500-errors`, and so on). Open a pull request per task and don't merge it yourself.
3. **Prove every "Done when" with a real check** (the script from I0, curl, or a test) and show the output.
4. **Don't break what works:**
   - titles, descriptions, canonicals and redirects;
   - the 404 handling for unknown URLs and structured data;
   - server-rendered offers on the homepage and store pages;
   - `Allow: /api/offers` in robots.txt.
5. **Don't invent facts.** That includes publication days per store, numbers and names. Put `TODO(owner): …` where data is missing, and list all TODOs in the PR.
6. **Check against Search Console data when you have it.** If `docs/seo/gsc/` contains CSV exports from Search Console, use them to confirm which URLs sit in which reason before changing anything. Report where they differ from the analysis.

## Context (observed from outside; confirm in the code)

- **Stack:** Next.js App Router on Vercel, with Clerk for login.
- **Routes:**
  - `/{store}` for 9 stores;
  - `/{category}` for 24 categories;
  - `/{store}/{category}` for 216 combinations;
  - `/{store}/volgende-week`;
  - `?pagina=N` pagination;
  - `/sign-in`, `/sign-up`, `/favorites` and `/basket`;
  - `/mcp`, `/llms.txt`, `/sitemap.xml` and `/robots.txt`.
- **Current robots.txt:**

```
User-Agent: *
Allow: /
Allow: /api/offers
Disallow: /api/
Disallow: /mcp
Disallow: /sign-in
Disallow: /sign-up
Disallow: /basket
Disallow: /favorites

Sitemap: https://bonusfinder.nu/sitemap.xml
```

## Order

| # | Task | Priority | Why this order |
| --- | --- | --- | --- |
| I0 | Indexability check script | First | Every other task uses it as its test |
| I1 | No more 500s on store × category pages | High | 5xx slows down crawling of the whole site |
| I2 | One indexability rule, stable per week | High | Fixes `/eieren` in the sitemap and the weekly flip (T13) |
| I3 | Sitemap with only the strong URLs | High | Needs I2 |
| I4 | robots.txt no longer hides `noindex` | Medium | Small change |
| I5 | "Volgende week" pages are never empty | Medium | |
| I6 | Hubs link only to indexable pages | Medium | Needs I2 |
| I7 | Make indexable pages worth indexing | Medium | The fix for "Crawled – currently not indexed" |
| I8 | Page indexed without content | Low | Waits for the URL from Search Console |

---

## I0. Indexability check script

Create `scripts/seo/check-indexability.mjs` (Node 18+, no dependencies) and an npm script `seo:check`.

**Input:** base URL as the first argument, default `https://bonusfinder.nu`. It must also work against `http://localhost:3000` for a local production build.

**URLs to check:**

- every URL in `/sitemap.xml`;
- all store × category combinations, taken from the store and category constants in the code, not from a hard-coded copy;
- the four account pages, `/mcp`, `/llms.txt`, `/en`;
- a few parameter URLs: `/albert-heijn?q=koffie`, `/albert-heijn?sort=discount`, `/albert-heijn?timeframe=upcoming`.

**Per URL, record:**

- HTTP status, with redirects followed manually so the Location header is recorded;
- `x-robots-tag` and the meta robots tag;
- the canonical;
- `x-vercel-cache`;
- the number of server-rendered product cards in `<main>` (pick the selector that matches the card component) and the word count of `<main>`;
- whether the URL is in the sitemap;
- every internal `<a href>` on the page.

**Fail with exit code 1 on:**

- any 5xx;
- a sitemap URL that isn't 200, has `noindex`, or has a canonical other than itself;
- an indexable store × category URL that isn't in the sitemap;
- a URL that has `noindex` but is blocked in robots.txt (Google can't see the `noindex`);
- a link from a sitemap page to a URL that returns 4xx or 5xx.

**Warn (no failure) on:**

- a sitemap page with fewer than 3 product cards and fewer than 150 words in `<main>`;
- a link from a sitemap page to a `noindex` URL. This becomes a failure after I6.

**Output:**

- a summary table in the terminal;
- a CSV at `docs/seo/gsc/indexability-YYYY-MM-DD.csv`.

Use at most 4 requests at a time and the user agent `bonusfinder-seo-check`.

**Done when:**

- [ ] `npm run seo:check` runs against production and against `next build && next start`.
- [ ] Against production, it reports at least the three issues from the analysis: `/eieren` noindex in the sitemap, the account pages blocked in robots.txt, and a 500 on a combination with 0 offers if one occurs during the run.
- [ ] You've shown the summary and named every difference from the "Live check" section of the analysis.

## I1. No more 500s on store × category pages

**What we saw (10 December):**

- 9 combinations with 0 offers returned 500. Afterwards, 8 of them returned 200 with `noindex` from the Vercel cache.
- `/gall-en-gall/huisdier` returned 500 on every uncached request (`x-vercel-cache: MISS`).
- The body is Next.js's built-in 500 page.

**Find the cause:**

1. Run `next build && next start` and request `/gall-en-gall/huisdier` and a few other combinations with 0 offers. Read the server log.
2. If you have access, check the runtime logs on Vercel for these paths (`vercel logs`).
3. **Suspects:** code that assumes at least one offer:
   - `reduce` without a start value;
   - `offers[0].…`;
   - `Math.max(...[])`;
   - the answer block, FAQ answers, cijferzinnen (number sentences) or JSON-LD built from an empty list;
   - `generateMetadata`.

**Fix:**

- **Never return 5xx for a missing offer.** Empty lists must render.
- **Combinations that can't exist return 404.** Use `notFound()` for categories a store doesn't sell, such as Gall & Gall × huisdier. Base this on a fixed list of categories per store (see I2), not on this week's offers.
- **Possible combinations that are empty this week** follow the rules from I2.
- **Add a test** that renders the template helpers with an empty offer list.

**Done when:**

- [ ] All 216 combinations return 200 or 404 on a local production build, with a cold cache, twice in a row.
- [ ] The script reports 0 URLs with 5xx against the local build and, after deploy, against production.
- [ ] The empty-list test is in the test suite and passes.

## I2. One indexability rule, stable per week

**Problem:**

- `/eieren` is in the sitemap and has `noindex`.
- Store × category pages switch between indexable and `noindex` from week to week (T13).
- The page, the sitemap and the internal links each decide on their own, or at different moments.

**Fix:** one function, for example `getIndexability(route)`, returning `index`, `noindex` or `notFound`. `generateMetadata` (robots), `sitemap.ts`, the internal link components and the JSON-LD all use it.

**Rules:**

| Page type | Rule |
| --- | --- |
| Homepage, /aanbiedingen, store pages, the 24 category pages | Always `index`, always in the sitemap. An empty week gets a 200 page with fallback content (below), not `noindex` |
| Store × category, on the allowlist | `index`, in the sitemap |
| Store × category, possible but not on the allowlist | `noindex, follow`, not in the sitemap, no links from hubs (I6). Users can still reach it through the filters |
| Store × category, impossible | `notFound()` (404), not in the sitemap, not linked |
| Pagination `?pagina=N` | Self-canonical, `index`, not in the sitemap (I3) |
| Account pages | `noindex, follow` (I4) |

**Changed 17 December 2026 (UX review SEO-01):** a store, category or store × category page with zero current offers is now `noindex, follow` and left out of the sitemap and the hub links, even when it is always-indexable or on the allowlist above. It still returns 200 with the fallback content. With at least one offer the table above applies unchanged. The count is the feed's own (`validFrom <= now <= validUntil`). Whether pages with 1 to 4 offers that aren't on the allowlist become indexable waits until the domain move has settled.

**Allowlist:**

- Store the allowlist as a committed file, for example `src/seo/indexable-combos.ts`. It must not be computed per request.
- If offer history is stored, base it on the last 8 weeks: a combination qualifies if it had at least N offers in at least 6 of the 8 weeks.
- If history isn't stored, start from today's 129 indexable combinations and drop those below the threshold.
- **Show the distribution of offer counts per combination first and propose N.** The owner picks the threshold.
- Write down in the file how and when it is updated, for example once a month and by hand.

**Fallback content for an empty week on always-indexable pages:**

- a sentence that there are no offers this week, with the week number and dates;
- links to related categories and to stores that do have offers in the category;
- if history exists, the most recent week with offers.

Don't make up anything that isn't in the data.

**Done when:**

- [ ] The script reports 0 sitemap URLs with `noindex`, and `/eieren` returns 200 without `noindex`.
- [ ] Two runs of the script, before and after a data refresh, list the same set of indexable combinations.
- [ ] `getIndexability` is the only place where the noindex decision is made (show it with a grep for `noindex` and `robots:`).
- [ ] Impossible combinations return 404 and appear nowhere in the sitemap or the links.

## I3. Sitemap with only the strong URLs

**Problem:** 119 of the 293 sitemap URLs are pagination pages. Each one is a moving slice of the same offers that is also on page 1. Google rarely indexes them, and they dilute the signal for a new domain.

**Fix:**

- **Remove `?pagina=N` from the sitemap.** Pagination stays as it is: self-canonical, indexable, and linked with plain `<a href>` links. Don't canonicalise it to page 1 and don't give it `noindex`.
- **The sitemap contains only URLs where `getIndexability` returns `index`,** apart from pagination.
- **`lastmod` per URL is the last change in that page's offers**, not the build time or the request time (T5).

**Done when:**

- [ ] The sitemap holds about 174 URLs (293 minus 119), give or take the combinations the I2 allowlist adds or removes. Report the exact number.
- [ ] Every sitemap URL passes the script.
- [ ] `/albert-heijn?pagina=2` still returns 200 with a self-canonical and is reachable from `/albert-heijn` through an `<a href>`.

## I4. robots.txt no longer hides `noindex`

**Problem:** `/sign-in`, `/sign-up`, `/basket` and `/favorites` have `noindex`, but robots.txt blocks them, so Google never sees it. The earlier audit recommended both; that was wrong.

**Fix:** remove the four Disallow lines and keep the `noindex`. Keep `Disallow: /api/`, `Allow: /api/offers` and `Disallow: /mcp`. Depending on I8, `/mcp` may change too.

**Done when:**

- [ ] robots.txt has no Disallow lines for the four account pages.
- [ ] `curl -s -A "Googlebot" https://bonusfinder.nu/favorites | grep -io 'noindex'` finds the meta tag.
- [ ] The script reports no URLs that have `noindex` and are blocked in robots.txt.

## I5. "Volgende week" pages are never empty

**Problem:** on Thursday 10 December, 8 of the 9 `/{store}/volgende-week` pages had 0 offers and about 30 words. They're in the sitemap and stay indexable, which is the right choice for a stable URL, but empty they won't get indexed.

**Fix:** when next week's offers aren't in yet, show the following in the server HTML:

- **Next week's dates.** For example: "Albert Heijn bonus week 51: 14 t/m 20 december 2026".
- **A status sentence** saying the offers aren't in yet and when they're expected. Only use a day and time where a source exists:
  - Albert Heijn: Friday afternoon around 13:00, per ah.nl.
  - Other stores: use the data or the code if they say it, otherwise `TODO(owner)`.
- **This week's top 5 to 10 offers from the store,** as normal product cards, with a link to the store page.
- **A short FAQ answer:** "Staan de {store} aanbiedingen van volgende week al online?" in the A2 style. The first sentence names the store and is at most 160 characters.

Once the offers are in, the page shows the full list like a store page.

**Done when:**

- [ ] With no data for next week, the server HTML of each `/{store}/volgende-week` contains the dates, the status sentence and at least 5 product cards.
- [ ] No publication day is shown for a store that has no source for it.
- [ ] The script shows no thin-page warning for these 9 URLs.

## I6. Hubs link only to indexable pages

**Problem:** /albert-heijn links to 6 `noindex` combinations, /vis to 6, /plus to 4 and /dirk to 2. Google keeps crawling pages it isn't allowed to index, which is crawl time a new domain can't spare.

**Fix:**

- Store and category pages render `<a href>` links only to combinations where `getIndexability` returns `index`.
- Combinations that aren't allowlisted stay reachable through the on-page filter, without an `<a href>` in the server HTML.
- Leave the navigation to stores and categories as it is.

**Done when:**

- [ ] The script reports 0 links from sitemap pages to `noindex` URLs, and this check is now a failure, not a warning.
- [ ] The filter UI still lets users open every possible combination.

## I7. Make indexable pages worth indexing

This is the fix for the 37 "Crawled – currently not indexed" pages. Store × category pages are mostly a subset of the store page and the category page, with the same template text.

1. **Check the status of the earlier content tasks** in `CLAUDE_CODE_TAKEN.md` and report what's done:
   - A1, the answer block under the H1;
   - A2 and A3, the FAQ answers;
   - A6, the visible update time;
   - G1 and G4, the cijferzinnen (number sentences) and source line;
   - O7, specific headings;
   - O9, readable category names;
   - A5, the comparison table on category pages.
2. **Build the open ones in the store × category template first.** That template has the most URLs in this bucket.
3. **Add one sentence that's unique to each store × category page** and compares it with other stores, from live data. Example of the pattern: "In week 50 heeft Albert Heijn 16 groente-aanbiedingen, na Dirk (17) de meeste." The first sentence names the store and the category and is at most 160 characters.
4. **Category pages get the comparison table from A5:** store, number of offers, lowest price, largest discount.

Follow the text rules in `CLAUDE_CODE_TAKEN.md`: no openers like "Dit", "Het" or "Deze", no raw labels or asterisks in running text, and "Bonusfinder" written the same way everywhere.

**Done when:**

- [ ] A status table for the earlier tasks is in the PR.
- [ ] For 5 random allowlisted store × category pages, the first paragraph in the server HTML names the store, the category, the count and at least one other store.
- [ ] Every category page has the comparison table in its server HTML.

## I8. Page indexed without content

This waits for the URL from Search Console. The owner exports it into `docs/seo/gsc/`; see `GSC_MANUAL_STEPS.md`.

| If the URL is | Then |
| --- | --- |
| An account page | Solved by I4. Nothing else to do |
| `/mcp` | Add the response header `X-Robots-Tag: noindex` to every `/mcp` response and remove `Disallow: /mcp` from robots.txt, so Google can see it |
| `/llms.txt` or another non-HTML file | Add `X-Robots-Tag: noindex` for that path |
| A content page (store, category, combination) | Compare the server HTML with what the browser shows, and report what's missing |

**Done when:**

- [ ] The URL is known and the matching row above has been carried out and checked with curl.
