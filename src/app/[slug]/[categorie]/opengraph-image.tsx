// Share image for /<winkel>/<categorie>: the page's H1.
import { landingTitle } from "@/lib/landing-copy";
import { OG_CONTENT_TYPE, OG_SIZE, ogImage } from "@/lib/og-image";
import { categoryByUrlSlug, nounTitle, storeByUrlSlug } from "@/lib/seo";
import { getIndexability } from "@/lib/indexability";

export const alt = "Aanbiedingen deze week op check de bonus";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function Image({ params }: { params: Promise<{ slug: string; categorie: string }> }) {
  const { slug, categorie } = await params;
  const store = storeByUrlSlug(slug);
  const category = categoryByUrlSlug(categorie);
  if (!store || !category || getIndexability({ kind: "landing", store, category }) === "notFound") return ogImage({ title: "Check de bonus", subtitle: "Supermarktaanbiedingen op één plek" });
  return ogImage({
    title: landingTitle({ store, category }),
    subtitle: `${nounTitle(category)} in de aanbieding bij ${store.name}`,
  });
}
