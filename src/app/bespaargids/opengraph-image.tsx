// Share image for /bespaargids.
import { GUIDES } from "@/lib/guides/config";
import { OG_CONTENT_TYPE, OG_SIZE, ogImage } from "@/lib/og-image";

export const alt = "Bespaargids van check de bonus: tips om te besparen op boodschappen";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function Image() {
  return ogImage({ title: GUIDES.name, subtitle: "Tips en uitleg om slimmer boodschappen te doen" });
}
