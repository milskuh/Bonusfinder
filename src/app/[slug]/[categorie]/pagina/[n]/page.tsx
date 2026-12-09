// /albert-heijn/groente?pagina=2: page 2 and further of a store+category page.
// next.config.ts rewrites the ?pagina URL to this route; see
// src/app/[slug]/pagina/[n]/page.tsx.
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { FeedLanding } from "@/components/seo/feed-landing";
import { landingMetadata, parsePageNumber, scopeForCombo } from "@/lib/landing-route";
import { scopePath } from "@/lib/landing-copy";

export const revalidate = 1800;

export function generateStaticParams() {
  return [];
}

type Params = Promise<{ slug: string; categorie: string; n: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const p = await params;
  const scope = scopeForCombo(p.slug, p.categorie);
  const page = parsePageNumber(p.n);
  return scope && page ? landingMetadata(scope, page) : {};
}

export default async function StoreCategoryPageN({ params }: { params: Params }) {
  const p = await params;
  const scope = scopeForCombo(p.slug, p.categorie);
  const page = parsePageNumber(p.n);
  if (!scope || !page) notFound();
  if (page === 1) permanentRedirect(scopePath(scope));
  return <FeedLanding scope={scope} page={page} />;
}
