// /<winkel> (/albert-heijn) and /<categorie> (/alcohol): the offers feed opened
// on one store or one category. Store and category slugs never overlap, and
// static routes (/basket, /privacy, /aanbiedingen, …) take precedence over this
// dynamic one. Rendered on first visit, then served from the ISR cache. Later
// pages (?pagina=2) are pagina/[n]/page.tsx.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FeedLanding } from "@/components/seo/feed-landing";
import { landingMetadata, scopeForSlug } from "@/lib/landing-route";

export const revalidate = 1800;

// No build-time database access: each page renders on its first visit.
export function generateStaticParams() {
  return [];
}

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const scope = scopeForSlug((await params).slug);
  return scope ? landingMetadata(scope) : {};
}

export default async function SlugPage({ params }: { params: Params }) {
  const scope = scopeForSlug((await params).slug);
  if (!scope) notFound();
  return <FeedLanding scope={scope} />;
}
