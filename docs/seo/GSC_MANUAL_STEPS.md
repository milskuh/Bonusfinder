# bonusfinder.nu: Search Console steps for the owner

These steps happen in Search Console and need your account; Claude Code can't do them. They go with `GSC_INDEXING_ANALYSIS.md` and `GSC_INDEXING_TASKS.md`.

## Before Claude Code starts (about 15 minutes)

1. **Export the URLs per reason.**
   - In Search Console, open Indexing → Pages (Pagina's).
   - Click a reason in the table of not-indexed pages, then Export (Exporteren, top right) → CSV.
   - Save each export in the repo under `docs/seo/gsc/`:
     - `crawled-not-indexed.csv` for Gecrawld - momenteel niet geïndexeerd;
     - `noindex.csv` for Uitgesloten door tag noindex;
     - `alternate-canonical.csv` for Alternatieve pagina met correcte canonieke tag;
     - `redirect.csv` for Pagina met omleiding;
     - `indexed-without-content.csv` for Pagina geïndexeerd zonder content (in the non-critical table further down).

   Claude Code uses these to confirm which URLs sit in which reason. Without them, the URL matches in the analysis stay educated guesses.
2. **Inspect the one "indexed without content" URL.** Paste it into URL inspection (URL-inspectie), open the crawled page and look at the HTML and screenshot. Note what Google saw. This decides task I8.
3. **Filter the Pages report on the sitemap.** Switch the filter at the top from "All known pages" (Alle bekende pagina's) to "All submitted pages". Write down indexed and not indexed; that's your baseline for the sitemap.
4. **Check Crawl stats for server errors.** Under Settings → Crawl stats (Crawlstatistieken) → By response, open "Server error (5xx)". If Googlebot already hit the 500s on store × category pages, they're listed here.

## After the fixes are deployed

| When | What | Why |
| --- | --- | --- |
| After I1 | If a "Server error (5xx)" reason has appeared in the Pages report: Validate fix (Oplossing valideren) | Tells Google the errors are gone |
| After I3 | Sitemaps: submit `https://bonusfinder.nu/sitemap.xml` again and check the discovered URL count (about 174) | Google picks up the smaller sitemap sooner |
| After I3 | URL inspection → Request indexing (Indexering aanvragen) for the homepage and the 9 store pages, then the category pages over the next days | There's a daily limit of roughly ten URLs, so start with the pages that matter most |
| After I4 | Settings → robots.txt: check that Google has fetched the new version, and request a recrawl if not | Google can only see the `noindex` on account pages after the new robots.txt is read |
| After I7 | Validate fix on "Gecrawld - momenteel niet geïndexeerd" | This asks Google to crawl again. Some URLs usually still "fail", because indexing them remains Google's choice |

Don't validate "Uitgesloten door tag noindex", "Alternatieve pagina met correcte canonieke tag" or "Pagina met omleiding". Those are intended.

## When to look, and what to expect

Search Console data runs about two days behind.

| Check | What you want to see |
| --- | --- |
| Around 17 December | No 5xx in Crawl stats after the I1 deploy date. The sitemap shows the new count |
| Around 7 January | The indexed count rising toward the sitemap count. "Crawled – currently not indexed" no longer growing. "Excluded by noindex" may still rise slowly as Google finds older URLs, and that's fine |
| Every two weeks after that | Impressions per page in the Performance report. They only come once pages are indexed |

For a new domain, the number of sites linking to you decides how quickly indexing and impressions grow. The off-page plan covers that.
