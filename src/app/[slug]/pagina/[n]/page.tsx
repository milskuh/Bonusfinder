// /albert-heijn?pagina=2 and /groente?pagina=2: page 2 and further of a store
// or category page. next.config.ts rewrites the ?pagina URL to this route (the
// URL people and crawlers see keeps ?pagina; this path redirects to it), so
// each page is ISR-cached on its own. Page 1 redirects to the plain path.
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { FeedLanding } from "@/components/seo/feed-landing";
import { landingMetadata, parsePageNumber, scopeForSlug } from "@/lib/landing-route";
import { scopePath } from "@/lib/landing-copy";

export const revalidate = 1800;

export function generateStaticParams() {
  return [];
}

type Params = Promise<{ slug: string; n: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const p = await params;
  const scope = scopeForSlug(p.slug);
  const page = parsePageNumber(p.n);
  return scope && page ? landingMetadata(scope, page) : {};
}

export default async function SlugPageN({ params }: { params: Params }) {
  const p = await params;
  const scope = scopeForSlug(p.slug);
  const page = parsePageNumber(p.n);
  if (!scope || !page) notFound();
  if (page === 1) permanentRedirect(scopePath(scope));
  return <FeedLanding scope={scope} page={page} />;
}
