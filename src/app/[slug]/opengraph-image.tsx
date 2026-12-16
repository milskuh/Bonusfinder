// Share image for /<winkel> and /<categorie>: the page's H1.
import { landingTitle } from "@/lib/landing-copy";
import { OG_CONTENT_TYPE, OG_SIZE, ogImage } from "@/lib/og-image";
import { categoryByUrlSlug, nounTitle, storeByUrlSlug } from "@/lib/seo";

export const alt = "Aanbiedingen deze week op check de bonus";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const store = storeByUrlSlug(slug);
  const category = store ? undefined : categoryByUrlSlug(slug);
  if (!store && !category) return ogImage({ title: "Check de bonus", subtitle: "Supermarktaanbiedingen op één plek" });
  return ogImage({
    title: landingTitle({ store, category }),
    subtitle: store
      ? `Alle aanbiedingen van ${store.name} op een rij`
      : `${nounTitle(category!)} in de aanbieding bij alle supermarkten`,
  });
}
