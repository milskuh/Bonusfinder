// Share image for the home page and every page without its own (/aanbiedingen,
// /privacy): the site's card in its wide shape (src/lib/og-brand-card.tsx).
// Store and category pages have theirs in [slug]/ (the plain green one from
// src/lib/og-image.tsx). WhatsApp gets the square shape instead: the
// middleware rewrites its requests for this route to /og/whatsapp.
import { brandCard } from "@/lib/og-brand-card";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og-image";

export const alt = "Check de bonus: alle supermarktaanbiedingen van deze week op één plek";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function Image() {
  return brandCard(OG_SIZE);
}
