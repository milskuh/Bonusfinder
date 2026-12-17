// src/lib/structured-data.ts
// schema.org builders for the landing pages and home page. Pure functions of the
// page data, so what the structured data says always matches the visible text
// (Google requires that for FAQ and Product markup).
import { APP_NAME, APP_DESCRIPTION, SITE_URL } from "@/lib/config";
import { authorPath, type Author } from "@/lib/guides/authors";
import { endDayNL } from "@/lib/seo";
import { offerImages } from "@/lib/offer-image";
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

/** The deal's photo, when it has one Google can fetch (an https URL). */
function productImage(o: OfferListItem): string | undefined {
  const first = offerImages(o)[0];
  return first?.startsWith("https://") ? first : undefined;
}

/**
 * The page as a CollectionPage whose main entity is the list of deals shown:
 * every offer card in the HTML. Only offers with a published price and a photo
 * become Product/Offer items: an Offer without a price is invalid markup, and
 * Google's merchant listings reject a Product without `image` ("Ontbrekend
 * veld 'image'" in Search Console). Each Offer points at this page: the
 * canonical URL where the deal is shown.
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
      // halve prijs" deal) or without a photo is listed by name, not as a
      // Product: a Product needs an Offer with a price, and an image.
      numberOfItems: opts.offers.length,
      itemListElement: opts.offers.map((o, i) => {
        const image = productImage(o);
        return o.salePrice == null || !image
          ? { "@type": "ListItem", position: i + 1, name: o.product.name, url }
          : {
              "@type": "ListItem",
              position: i + 1,
              item: {
                "@type": "Product",
                name: o.product.name,
                ...(o.product.brand && { brand: { "@type": "Brand", name: o.product.brand } }),
                image,
                offers: {
                  // A deal on several products at different prices (AH "1 euro
                  // korting" on six kinds of chicken) is a range, not one price.
                  ...(o.salePriceMax != null && Number(o.salePriceMax) > Number(o.salePrice)
                    ? {
                        "@type": "AggregateOffer",
                        lowPrice: Number(o.salePrice).toFixed(2),
                        highPrice: Number(o.salePriceMax).toFixed(2),
                      }
                    : { "@type": "Offer", price: Number(o.salePrice).toFixed(2) }),
                  priceCurrency: "EUR",
                  validFrom: o.validFrom,
                  priceValidUntil: endDayNL(new Date(o.validUntil)),
                  url,
                  seller: { "@type": "Organization", name: o.supermarket.name },
                },
              },
            };
      }),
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
      logo: `${SITE_URL}/brand/checkdebonus-icon-512.png`,
    },
  ];
}

// ---------------------------------------------------------------------------
// Bespaargids
// ---------------------------------------------------------------------------

// Publisher of the posts. Their author is a person (src/lib/guides/authors.ts).
const GUIDES_PUBLISHER: Json = {
  "@type": "Organization",
  name: "Check de bonus",
  url: `${SITE_URL}/`,
  logo: { "@type": "ImageObject", url: `${SITE_URL}/brand/checkdebonus-icon-512.png`, width: 512, height: 512 },
};

/**
 * An author as a Person, identified by their author page (`@id`), so the
 * BlogPostings and the ProfilePage name the same person. Only what authors.ts
 * holds: no photo or sameAs until they are supplied.
 */
export function personLd(a: Author): Json {
  const url = `${SITE_URL}${authorPath(a.slug)}`;
  return {
    "@type": "Person",
    "@id": `${url}#person`,
    name: a.name,
    url,
    jobTitle: a.role,
    description: a.summary,
    ...(a.photo ? { image: `${SITE_URL}${a.photo.src}` } : {}),
    ...(a.profiles.length > 0 ? { sameAs: a.profiles.map((p) => p.url) } : {}),
  };
}

/** An author page: a ProfilePage about the person, with their posts. */
export function profilePageLd(a: Author, posts: Array<{ title: string; path: string; datePublished: string }>): Json {
  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url: `${SITE_URL}${authorPath(a.slug)}`,
    inLanguage: "nl-NL",
    mainEntity: personLd(a),
    ...(posts.length > 0
      ? {
          hasPart: posts.map((p) => ({
            "@type": "BlogPosting",
            headline: p.title,
            url: `${SITE_URL}${p.path}`,
            datePublished: p.datePublished,
          })),
        }
      : {}),
  };
}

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
  author: Author;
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
    author: personLd(a.author),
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
