import type { Metadata } from "next";
import { PrivacyContent } from "./privacy-content";

// Public, indexable page (allowed in robots.ts). Title is NL because the site is
// Dutch-first; the body follows the visitor's NL/EN toggle (privacy-content.tsx).
export const metadata: Metadata = {
  title: "Privacybeleid",
  description:
    "Hoe Bonusfinder omgaat met je gegevens: wat we verwerken, waarom, en welke rechten je hebt onder de AVG/GDPR.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return <PrivacyContent />;
}
