// src/lib/structured-data.ts
// schema.org builders for the landing pages and home page. Pure functions of the
// page data, so what the structured data says always matches the visible text
// (Google requires that for FAQ and Product markup).
import { APP_NAME, APP_DESCRIPTION, SITE_URL } from "@/lib/config";
import { endDayNL } from "@/lib/seo";
import type { OfferListItem } from "@/hooks/use-offers";

type Json = Record<string, unknown>;

export interface Crumb {
  name: string;
  path: string;
}

export function breadcrumbLd(crumbs: Crumb[]): Json {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: `${SITE_URL}${c.path}`,
    })),
  };
}

export function faqLd(faq: Array<{ q: string; a: string }>): Json {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };
}

/**
 * The page as a CollectionPage whose main entity is the list of deals shown:
 * every offer card in the HTML. Only offers with a published price become
 * Product/Offer items (an Offer without a price is invalid markup). Each Offer
 * points at this page: the canonical URL where the deal is shown.
 */
export function offerListLd(opts: {
  name: string;
  description: string;
  path: string;
  offers: OfferListItem[];
  /** When the offers were last fetched (ISO): the time shown as "Laatst bijgewerkt". */
  dateModified?: string | null;
}): Json {
  const url = `${SITE_URL}${opts.path}`;
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: opts.name,
    description: opts.description,
    url,
    ...(opts.dateModified && { dateModified: opts.dateModified }),
    inLanguage: "nl-NL",
    isPartOf: { "@type": "WebSite", name: APP_NAME, url: SITE_URL },
    mainEntity: {
      "@type": "ItemList",
      // Every offer whose card is on the page. One without a price (a "2e
      // halve prijs" deal) is listed by name, not as a Product: a Product
      // needs an Offer with a price.
      numberOfItems: opts.offers.length,
      itemListElement: opts.offers.map((o, i) =>
        o.salePrice == null
          ? { "@type": "ListItem", position: i + 1, name: o.product.name, url }
          : {
              "@type": "ListItem",
              position: i + 1,
              item: {
                "@type": "Product",
                name: o.product.name,
                ...(o.product.brand && { brand: { "@type": "Brand", name: o.product.brand } }),
                ...(o.product.imageUrl?.startsWith("https://") && { image: o.product.imageUrl }),
                offers: {
                  "@type": "Offer",
                  price: Number(o.salePrice).toFixed(2),
                  priceCurrency: "EUR",
                  validFrom: o.validFrom,
                  priceValidUntil: endDayNL(new Date(o.validUntil)),
                  url,
                  seller: { "@type": "Organization", name: o.supermarket.name },
                },
              },
            },
      ),
    },
  };
}

/** Site-wide identity for the home page. */
export function siteLd(): Json[] {
  return [
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: APP_NAME,
      url: SITE_URL,
      description: APP_DESCRIPTION,
      inLanguage: "nl-NL",
    },
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      name: APP_NAME,
      url: SITE_URL,
      logo: `${SITE_URL}/brand/bonusfinder-icon-512.png`,
    },
  ];
}

// ---------------------------------------------------------------------------
// Bespaargids
// ---------------------------------------------------------------------------

// Publisher and author of the posts. "Bonusfinder.nu", not "Bonusfinder", in
// schema (CLAUDE.md: BonusFinder.com is another company). The posts name no
// person until the maker's details are supplied (CLAUDE.md, TODO(Milan)).
const GUIDES_PUBLISHER: Json = {
  "@type": "Organization",
  name: "Bonusfinder.nu",
  url: `${SITE_URL}/`,
  logo: { "@type": "ImageObject", url: `${SITE_URL}/brand/bonusfinder-icon-512.png`, width: 512, height: 512 },
};

/** One post as a BlogPosting. */
export function articleLd(a: {
  title: string;
  description: string;
  path: string;
  datePublished: string;
  dateModified: string;
  /** Absolute URL of the post's image (its cover, else its share image). */
  image: string;
  section: string;
}): Json {
  const url = `${SITE_URL}${a.path}`;
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: a.title,
    description: a.description,
    url,
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    datePublished: a.datePublished,
    dateModified: a.dateModified,
    image: [a.image],
    inLanguage: "nl-NL",
    articleSection: a.section,
    author: GUIDES_PUBLISHER,
    publisher: GUIDES_PUBLISHER,
  };
}

/** The overview page as a Blog listing its posts. */
export function blogLd(b: {
  name: string;
  description: string;
  path: string;
  posts: Array<{ title: string; path: string; datePublished: string }>;
}): Json {
  return {
    "@context": "https://schema.org",
    "@type": "Blog",
    name: b.name,
    description: b.description,
    url: `${SITE_URL}${b.path}`,
    inLanguage: "nl-NL",
    publisher: GUIDES_PUBLISHER,
    blogPost: b.posts.map((p) => ({
      "@type": "BlogPosting",
      headline: p.title,
      url: `${SITE_URL}${p.path}`,
      datePublished: p.datePublished,
    })),
  };
}
