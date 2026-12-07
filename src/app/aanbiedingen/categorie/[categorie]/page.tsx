// /aanbiedingen/categorie/<categorie> — indexable landing page per product
// category across all supermarkets ("vlees aanbiedingen", "bier in de
// aanbieding"). Server-rendered and revalidated like the store pages.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LandingPage } from "@/components/seo/landing-page";
import { getLandingData } from "@/lib/queries/landing";
import { breadcrumbLd, faqLd, offerListLd } from "@/lib/structured-data";
import { SITE_URL } from "@/lib/config";
import {
  CATEGORY_PAGES,
  categoryByUrlSlug,
  categoryPath,
  euroLabel,
  feedPath,
  listLabel,
  storeByDbSlug,
  storePath,
  type CategoryPage,
} from "@/lib/seo";

export const revalidate = 1800;

// Render each page on its first visit, then serve it from the ISR cache (no
// build-time database access). Unknown slugs still 404 via notFound().
export function generateStaticParams() {
  return [];
}

type Params = Promise<{ categorie: string }>;

const titleFor = (c: CategoryPage) => `${c.label} aanbiedingen deze week`;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const cat = categoryByUrlSlug((await params).categorie);
  if (!cat) return {};
  const data = await getLandingData({ category: cat.category });
  const stores = listLabel(data.byStore.slice(0, 4).map((s) => s.name));
  const description =
    data.total > 0
      ? `${data.total} aanbiedingen voor ${cat.noun} deze week bij ${stores} en meer. Vergelijk prijzen en kortingen van alle supermarkten op één plek.`
      : `Aanbiedingen voor ${cat.noun} bij alle supermarkten, dagelijks bijgewerkt op Bonusfinder.`;
  const path = categoryPath(cat);
  return {
    title: `${titleFor(cat)} – alle supermarkten`,
    description,
    alternates: { canonical: path },
    robots: data.total > 0 ? undefined : { index: false, follow: true },
    openGraph: { title: titleFor(cat), description, url: path, type: "website", locale: "nl_NL" },
  };
}

export default async function CategoryLandingPage({ params }: { params: Params }) {
  const cat = categoryByUrlSlug((await params).categorie);
  if (!cat) notFound();

  const data = await getLandingData({ category: cat.category });
  const path = categoryPath(cat);
  const h1 = titleFor(cat);
  const storeNames = data.byStore.map((s) => s.name);
  const intro =
    data.total > 0
      ? `${data.total} aanbiedingen voor ${cat.noun} bij ${listLabel(storeNames)}. Gesorteerd op grootste korting, met de prijs per stuk, kilo of liter waar de winkel die publiceert.`
      : `Er staan deze week geen aanbiedingen voor ${cat.noun} in Bonusfinder.`;

  const faq: Array<{ q: string; a: string }> = [];
  if (data.total > 0) {
    faq.push({
      q: `Bij welke supermarkt is ${cat.noun} deze week in de aanbieding?`,
      a: `Deze week bij ${listLabel(data.byStore.map((s) => `${s.name} (${s.count})`))}.`,
    });
  }
  if (data.cheapest) {
    faq.push({
      q: `Wat is de goedkoopste aanbieding voor ${cat.noun}?`,
      a: `${data.cheapest.name} bij ${data.cheapest.store} voor ${euroLabel(data.cheapest.price)}.`,
    });
  }
  if (data.biggestDiscount) {
    faq.push({
      q: `Waar is de korting op ${cat.noun} het grootst?`,
      a: `Bij ${data.biggestDiscount.store}: ${data.biggestDiscount.percent}% korting op ${data.biggestDiscount.name}.`,
    });
  }

  const crumbs = [
    { name: "Bonusfinder", path: "/" },
    { name: "Aanbiedingen", path: "/aanbiedingen" },
    { name: cat.label, path },
  ];
  const offerUrl = (o: { product: { name: string }; supermarket: { slug: string } }) =>
    `${SITE_URL}${feedPath({ q: o.product.name, supermarket: o.supermarket.slug })}`;

  return (
    <LandingPage
      crumbs={crumbs}
      h1={h1}
      intro={intro}
      offersHeading={`Grootste kortingen op ${cat.noun}`}
      offers={data.offers}
      total={data.total}
      feedHref={feedPath({ category: cat.category })}
      feedLabel={`Alle ${data.total} aanbiedingen voor ${cat.noun} bekijken en filteren`}
      emptyText={`Geen actuele aanbiedingen voor ${cat.noun}.`}
      linkSections={[
        {
          heading: `${cat.label} per supermarkt`,
          links: data.byStore.map((s) => ({
            href: feedPath({ supermarket: s.slug, category: cat.category }),
            label: s.name,
            count: s.count,
          })),
        },
        {
          heading: "Andere categorieën",
          links: CATEGORY_PAGES.filter((c) => c.urlSlug !== cat.urlSlug).map((c) => ({
            href: categoryPath(c),
            label: c.label,
          })),
        },
        {
          heading: "Aanbiedingen per supermarkt",
          links: data.byStore.flatMap((s) => {
            const page = storeByDbSlug(s.slug);
            return page ? [{ href: storePath(page), label: `${page.name} ${page.dealWord}` }] : [];
          }),
        },
      ]}
      faqHeading={`Veelgestelde vragen over ${cat.noun} in de aanbieding`}
      faq={faq}
      jsonLd={[
        breadcrumbLd(crumbs),
        offerListLd({ name: h1, description: intro, path, offers: data.offers, offerUrl }),
        ...(faq.length > 0 ? [faqLd(faq)] : []),
      ]}
    />
  );
}
