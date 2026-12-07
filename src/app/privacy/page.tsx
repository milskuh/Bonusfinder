import type { Metadata } from "next";
import { PrivacyContent } from "./privacy-content";

// Public, indexable page (allowed in robots.ts). Title is NL because the site is
// Dutch-first; the body follows the visitor's NL/EN toggle (privacy-content.tsx).
const description =
  "Hoe Bonusfinder omgaat met je gegevens: wat we verwerken, waarom, en welke rechten je hebt onder de AVG/GDPR.";

export const metadata: Metadata = {
  title: "Privacybeleid",
  description,
  alternates: { canonical: "/privacy" },
  openGraph: { title: "Privacybeleid | Bonusfinder", description, url: "/privacy", type: "website", locale: "nl_NL" },
};

export default function PrivacyPage() {
  return <PrivacyContent />;
}
