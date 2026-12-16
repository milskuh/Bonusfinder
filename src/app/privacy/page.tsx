import type { Metadata } from "next";
import { PrivacyContent } from "./privacy-content";
import { openGraphFor } from "@/lib/seo";

// Public, indexable page (allowed in robots.ts). Title is NL because the site is
// Dutch-first; the body follows the visitor's NL/EN toggle (privacy-content.tsx).
const description =
  "Hoe CheckDeBonus omgaat met je gegevens: wat we verwerken, waarom, en welke rechten je hebt onder de AVG/GDPR.";

export const metadata: Metadata = {
  title: "Privacybeleid",
  description,
  alternates: { canonical: "/privacy" },
  openGraph: openGraphFor({ title: "Privacybeleid | CheckDeBonus", description, path: "/privacy" }),
};

export default function PrivacyPage() {
  return <PrivacyContent />;
}
