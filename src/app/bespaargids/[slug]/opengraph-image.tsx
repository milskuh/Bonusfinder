// Share image for a Bespaargids post: its title on the brand colours.
import { GUIDES, topicLabel } from "@/lib/guides/config";
import { getGuide, getGuides } from "@/lib/guides/content";
import { OG_CONTENT_TYPE, OG_SIZE, ogImage } from "@/lib/og-image";

export const alt = "Artikel uit de Bespaargids van check de bonus";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export function generateStaticParams() {
  return getGuides().map((g) => ({ slug: g.slug }));
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const g = getGuide((await params).slug);
  return ogImage({
    title: g?.title ?? GUIDES.name,
    subtitle: g ? `${GUIDES.name} · ${topicLabel(g.topic)}` : "Tips om te besparen op boodschappen",
  });
}
