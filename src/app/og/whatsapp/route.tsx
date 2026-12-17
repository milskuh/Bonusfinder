// The site's share card in its square shape, for WhatsApp only: the middleware
// rewrites WhatsApp's requests for /opengraph-image here. Why square: see
// src/lib/og-brand-card.tsx. Rendered once at build, like /opengraph-image.
import { brandCard, OG_WHATSAPP_SIZE } from "@/lib/og-brand-card";

export const dynamic = "force-static";

export function GET() {
  return brandCard(OG_WHATSAPP_SIZE);
}
