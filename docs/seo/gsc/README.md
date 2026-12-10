# Search Console data

Two kinds of files go here.

## Exports from Search Console (committed)

Indexing → Pages, one CSV per reason, named as in `docs/seo/GSC_MANUAL_STEPS.md`:

- `crawled-not-indexed.csv`: Gecrawld - momenteel niet geïndexeerd
- `noindex.csv`: Uitgesloten door tag noindex
- `alternate-canonical.csv`: Alternatieve pagina met correcte canonieke tag
- `redirect.csv`: Pagina met omleiding
- `indexed-without-content.csv`: Pagina geïndexeerd zonder content

They tell which URL sits in which reason. Compare them with the latest run of the check below before changing indexing rules.

## Output of `npm run seo:check` (not committed)

`scripts/seo/check-indexability.mjs` writes `indexability-YYYY-MM-DD.csv` for production and `indexability-YYYY-MM-DD-<host>.csv` for any other base URL. One row per URL: status and redirects, robots (meta and header), canonical, robots.txt rule, `x-vercel-cache`, offer cards and words in `<main>`, sitemap membership and every internal link. These files are large and change with every run, so `.gitignore` keeps them out; paste the terminal summary into the pull request instead.

```
npm run seo:check                              # production
npm run seo:check -- http://localhost:3000     # after npm run build && npm start
```
