// /<winkel>/volgende-week (/albert-heijn/volgende-week): a store's offers for
// next week, with its own title, H1 and canonical, also before the new folder
// is out (then it says when it is expected, and stays indexable). Only stores
// have this page; /groente/volgende-week is a 404. ISR like the store pages.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NextWeekLanding } from "@/components/seo/next-week-landing";
import { getNextWeekData } from "@/lib/queries/landing";
import { nextWeekCopy } from "@/lib/next-week";
import { openGraphFor, storeByUrlSlug, storeNextWeekPath, storePath } from "@/lib/seo";

export const revalidate = 1800;

export function generateStaticParams() {
  return [];
}

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const store = storeByUrlSlug((await params).slug);
  if (!store) return {};
  const { title, description } = nextWeekCopy(store, await getNextWeekData(store.dbSlug));
  const path = storeNextWeekPath(store);
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: path },
    openGraph: openGraphFor({ title, description, path, imagePath: `${storePath(store)}/opengraph-image` }),
  };
}

export default async function NextWeekPage({ params }: { params: Params }) {
  const store = storeByUrlSlug((await params).slug);
  if (!store) notFound();
  return <NextWeekLanding store={store} />;
}
