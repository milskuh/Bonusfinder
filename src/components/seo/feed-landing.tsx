// src/components/seo/feed-landing.tsx
// The page behind /<winkel>, /<categorie> and /<winkel>/<categorie>: the same
// interactive feed as the home page, opened on that filter, with its first page
// rendered on the server (so the offers are in the HTML), then (on a category
// page) the comparison per store, related links, the FAQ and structured data.
// Picking a filter in the feed that leads to another of these pages navigates
// there (offers-feed.tsx): the feed updates in place right away, and this
// page's own title, comparison, figures and FAQ follow from the server, the
// same as on a refresh. Search and sort only rewrite the query string.
import Link from "next/link";
import { notFound } from "next/navigation";
import { PaginationNav } from "./pagination-nav";
import { HERO_MIN, feedPageCount, heroItems } from "@/lib/offers-query";
import { storeByDbSlug, storeCategoryPath, storeNextWeekPath } from "@/lib/seo";
import { getIndexability } from "@/lib/indexability";
import { OffersFeed } from "@/components/offers/offers-feed";
import { JsonLd } from "./json-ld";
import { LandingExtras } from "./landing-extras";
import { CategoryComparison, type ComparisonRow } from "./category-comparison";
import {
  getBrowseCounts,
  getCategoryComparison,
  getHeroInitial,
  getLandingData,
  getLandingFeedPage,
} from "@/lib/queries/landing";
import { breadcrumbLd, faqLd, offerListLd } from "@/lib/structured-data";
import { landingFigures, landingIntro, landingSource } from "@/lib/landing-intro";
import {
  landingCrumbs,
  landingDescription,
  landingFaq,
  landingLinks,
  landingTitle,
  scopePagePath,
  type LandingScope,
} from "@/lib/landing-copy";

/** `page`: /albert-heijn?pagina=2 and further (404 past the last page). */
export async function FeedLanding({ scope, page = 1 }: { scope: LandingScope; page?: number }) {
  const { store, category } = scope;
  const scopeQuery = { supermarket: store?.dbSlug, category: category?.category };
  const first = page === 1;
  const [data, counts, hero, feedPage, comparison] = await Promise.all([
    getLandingData(scopeQuery),
    getBrowseCounts(),
    // The top-deals strip, the FAQ, the figures and the comparison table belong to the first page.
    first ? getHeroInitial(scopeQuery) : undefined,
    first ? undefined : getLandingFeedPage(scopeQuery, page),
    first && category && !store ? getCategoryComparison(category.category) : undefined,
  ]);
  const pageCount = feedPageCount(data.total);
  if (page > pageCount) notFound();
  // No offers on this page this week: the page says so, dated by the week of
  // all current offers (landingIntro), and is noindex (landingMetadata, SEO-01).
  const site = data.total === 0 ? await getLandingData({}) : null;
  const siteWindow = site?.usualFrom && site.usualUntil ? { from: site.usualFrom, until: site.usualUntil } : null;
  const shown = feedPage ?? data.firstPage;
  const crumbs = landingCrumbs(scope);
  const faq = first ? landingFaq(scope, data) : { nl: [], en: [] };
  const baseIntro = landingIntro(scope, data, siteWindow, counts);
  const figures = first && baseIntro ? landingFigures(scope, data, counts, baseIntro.week) : undefined;
  // "Albert Heijn bonus week 50 (…), pagina 2": each page its own H1.
  const intro =
    baseIntro && !first
      ? {
          ...baseIntro,
          nl: { ...baseIntro.nl, h1: `${baseIntro.nl.h1}, pagina ${page}` },
          en: { ...baseIntro.en, h1: `${baseIntro.en.h1}, page ${page}` },
        }
      : baseIntro;
  // The structured data lists the offers whose cards are in the HTML: the
  // top-deals strip (when it shows) and this page of the grid.
  const strip = hero
    ? heroItems({ fresh: hero.fresh?.items, drinks: hero.drinks?.items, filtered: hero.filtered?.items }, !!category)
    : [];
  const listed = [...(strip.length >= HERO_MIN ? strip : []), ...shown.items].filter(
    (o, i, all) => all.findIndex((x) => x.id === o.id) === i,
  );
  // A store links to its store × category page only when that page is indexable (I6).
  const comparisonRows: ComparisonRow[] = (comparison ?? []).map((r) => {
    const s = storeByDbSlug(r.slug);
    const linked = s && category && getIndexability({ kind: "landing", store: s, category, offers: r.count }) === "index";
    return { ...r, href: linked ? storeCategoryPath(s, category) : null, drinksShop: !!s?.drinksShop };
  });
  const pageHrefs = Array.from({ length: pageCount }, (_, i) => scopePagePath(scope, i + 1));

  return (
    <main>
      <JsonLd data={breadcrumbLd(crumbs)} />
      <JsonLd
        data={offerListLd({
          name: first ? landingTitle(scope) : `${landingTitle(scope)}, pagina ${page}`,
          description: landingDescription(scope, data, page),
          path: scopePagePath(scope, page),
          offers: listed,
          dateModified: data.updatedAt,
        })}
      />
      {faq.nl.length > 0 && <JsonLd data={faqLd(faq.nl)} />}

      {/* In the mint title band, right above the page title (offers-feed.tsx). */}
      <div className="bg-band text-band-muted [overflow-anchor:none]">
      <nav
        aria-label="Kruimelpad"
        className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-3 pt-4 text-sm sm:px-6"
      >
        <ol className="flex flex-wrap items-center gap-1.5">
          {crumbs.map((c, i) => (
            <li key={c.path} className="flex items-center gap-1.5">
              {i > 0 && <span aria-hidden>/</span>}
              {i < crumbs.length - 1 ? (
                <Link prefetch={false} href={c.path} className="hover:text-foreground hover:underline">
                  {c.name}
                </Link>
              ) : (
                <span aria-current="page" className="text-foreground">
                  {c.name}
                </span>
              )}
            </li>
          ))}
        </ol>
        {store && !category && (
          <Link prefetch={false} href={storeNextWeekPath(store)} className="font-medium text-foreground hover:underline">
            {store.name} {store.dealWord} volgende week
          </Link>
        )}
      </nav>
      </div>

      <OffersFeed
        initialSupermarkets={store ? [store.dbSlug] : []}
        initialCategories={category ? [category.category] : []}
        initialPage={shown}
        updatedAt={data.updatedAt}
        intro={intro}
        source={landingSource(scope)}
        heroInitial={hero}
      />

      <PaginationNav current={page} count={pageCount} hrefs={pageHrefs} />

      {category && baseIntro && comparisonRows.length > 0 && (
        <CategoryComparison category={category.category} week={baseIntro.week} rows={comparisonRows} />
      )}

      <LandingExtras
        storeSlug={store?.dbSlug}
        category={category?.category}
        sections={landingLinks(scope, counts)}
        faq={faq}
        figures={figures}
      />
    </main>
  );
}
