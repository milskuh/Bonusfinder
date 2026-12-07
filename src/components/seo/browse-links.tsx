// src/components/seo/browse-links.tsx
// Links to every store and category page, with live counts. Used on the home
// page (below the feed) and on /aanbiedingen. Gives crawlers a plain-HTML path
// to every landing page, and the home page real text even though its feed loads
// client-side. Headings start at h2 (the page owns h1).
//
// The counts are fetched on the server; the labels are rendered by a client
// component so they follow the NL/EN toggle like the rest of the UI.
import { getBrowseCounts } from "@/lib/queries/landing";
import { CATEGORY_PAGES, STORE_PAGES, categoryPath, storePath } from "@/lib/seo";
import { BrowseLinksView } from "./browse-links-view";

export async function BrowseLinks({ withAbout = false }: { withAbout?: boolean }) {
  const { byStore, byCategory } = await getBrowseCounts();
  return (
    <BrowseLinksView
      withAbout={withAbout}
      stores={STORE_PAGES.filter((s) => (byStore.get(s.dbSlug) ?? 0) > 0).map((s) => ({
        href: storePath(s),
        name: s.name,
        dealWord: s.dealWord,
        count: byStore.get(s.dbSlug) ?? 0,
      }))}
      categories={CATEGORY_PAGES.filter((c) => (byCategory.get(c.category) ?? 0) > 0).map((c) => ({
        href: categoryPath(c),
        category: c.category,
        count: byCategory.get(c.category) ?? 0,
      }))}
    />
  );
}
