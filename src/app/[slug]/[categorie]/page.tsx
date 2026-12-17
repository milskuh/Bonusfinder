// /<winkel>/<categorie> (/albert-heijn/alcohol): one store's deals in one
// category. Only allowlisted combinations with offers this week are indexable
// and in the sitemap; the rest are noindex, and a category the store doesn't sell is a 404
// (getIndexability, src/lib/indexability.ts). Rendered on first visit, then
// ISR-cached. Later pages (?pagina=2) are pagina/[n]/page.tsx.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FeedLanding } from "@/components/seo/feed-landing";
import { landingMetadata, scopeForCombo } from "@/lib/landing-route";

export const revalidate = 1800;

export function generateStaticParams() {
  return [];
}

type Params = Promise<{ slug: string; categorie: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const p = await params;
  const scope = scopeForCombo(p.slug, p.categorie);
  return scope ? landingMetadata(scope) : {};
}

export default async function StoreCategoryPage({ params }: { params: Params }) {
  const p = await params;
  const scope = scopeForCombo(p.slug, p.categorie);
  if (!scope) notFound();
  return <FeedLanding scope={scope} />;
}
