// /<winkel>/<categorie> (/albert-heijn/alcohol): one store's deals in one
// category. Thin combinations (fewer than MIN_COMBO_OFFERS offers) are noindex
// and left out of the sitemap. Rendered on first visit, then ISR-cached.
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

export function generateStaticParams() {
  return [];
}

type Params = Promise<{ slug: string; categorie: string }>;

function scopeFor(p: { slug: string; categorie: string }): LandingScope | null {
  const store = storeByUrlSlug(p.slug);
  const category = categoryByUrlSlug(p.categorie);
  return store && category ? { store, category } : null;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const scope = scopeFor(await params);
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

export default async function StoreCategoryPage({ params }: { params: Params }) {
  const scope = scopeFor(await params);
  if (!scope) notFound();
  return <FeedLanding scope={scope} />;
}
