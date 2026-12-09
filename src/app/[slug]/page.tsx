// /<winkel> (/albert-heijn) and /<categorie> (/alcohol): the offers feed opened
// on one store or one category. Store and category slugs never overlap, and
// static routes (/basket, /privacy, /aanbiedingen, …) take precedence over this
// dynamic one. Rendered on first visit, then served from the ISR cache.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FeedLanding } from "@/components/seo/feed-landing";
import { getLandingData } from "@/lib/queries/landing";
import { categoryByUrlSlug, openGraphFor, storeByUrlSlug } from "@/lib/seo";
import {
  isIndexable,
  landingDescription,
  landingMetaTitle,
  scopePath,
  type LandingScope,
} from "@/lib/landing-copy";

export const revalidate = 1800;

// No build-time database access: each page renders on its first visit.
export function generateStaticParams() {
  return [];
}

type Params = Promise<{ slug: string }>;

function scopeFor(slug: string): LandingScope | null {
  const store = storeByUrlSlug(slug);
  if (store) return { store };
  const category = categoryByUrlSlug(slug);
  return category ? { category } : null;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const scope = scopeFor((await params).slug);
  if (!scope) return {};
  const data = await getLandingData({ supermarket: scope.store?.dbSlug, category: scope.category?.category });
  const title = landingMetaTitle(scope);
  const description = landingDescription(scope, data);
  const path = scopePath(scope);
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: path },
    robots: isIndexable(scope, data.total) ? undefined : { index: false, follow: true },
    openGraph: openGraphFor({ title, description, path, imagePath: `${path}/opengraph-image` }),
  };
}

export default async function SlugPage({ params }: { params: Params }) {
  const scope = scopeFor((await params).slug);
  if (!scope) notFound();
  return <FeedLanding scope={scope} />;
}
