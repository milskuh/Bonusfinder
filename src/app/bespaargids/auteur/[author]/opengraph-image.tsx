// Share image for an author page: their name on the brand colours.
import { AUTHORS, getAuthor } from "@/lib/guides/authors";
import { GUIDES } from "@/lib/guides/config";
import { OG_CONTENT_TYPE, OG_SIZE, ogImage } from "@/lib/og-image";

export const alt = "Auteur van de Bespaargids van check de bonus";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export function generateStaticParams() {
  return AUTHORS.map((a) => ({ author: a.slug }));
}

export default async function Image({ params }: { params: Promise<{ author: string }> }) {
  const a = getAuthor((await params).author);
  return ogImage({
    title: a?.name ?? GUIDES.name,
    subtitle: a ? `${a.role} · Auteur van de ${GUIDES.name}` : "Tips om te besparen op boodschappen",
  });
}
