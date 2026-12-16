// Share image for the home page and every page without its own (/aanbiedingen,
// /privacy). Store and category pages have theirs in [slug]/.
import { OG_CONTENT_TYPE, OG_SIZE, ogImage } from "@/lib/og-image";

export const alt = "Check de bonus: alle supermarktaanbiedingen van deze week op één plek";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function Image() {
  return ogImage({
    title: "Alle supermarktaanbiedingen van deze week",
    subtitle: "Albert Heijn, Jumbo, Lidl, Aldi, Dirk, PLUS en meer op één plek",
  });
}
