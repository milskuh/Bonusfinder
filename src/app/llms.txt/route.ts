// /llms.txt — a plain-text map of the site for AI assistants and LLM crawlers
// (llmstxt.org convention): what check de bonus is, its most useful pages, and the
// MCP endpoint for live data. Built from the same slug lists as the sitemap.
import { APP_DESCRIPTION, SCRAPE_FREQUENCY, SITE_URL } from "@/lib/config";
import { CATEGORY_PAGES, NEXT_WEEK_PATH, STORE_PAGES, categoryPath, dealsPhrase, storePath } from "@/lib/seo";
import { GUIDES, guidePath } from "@/lib/guides/config";
import { getGuides } from "@/lib/guides/content";

export const revalidate = 86400;

export function GET(): Response {
  const guides = getGuides({ includeDrafts: false });
  const lines = [
    "# Check de bonus",
    "",
    `> ${APP_DESCRIPTION}`,
    "",
    `Check de bonus verzamelt ${SCRAPE_FREQUENCY.nl} de supermarktaanbiedingen (bonus, folderacties, 1+1 gratis, kortingen) van Albert Heijn, Jumbo, Lidl, Aldi, Dirk, PLUS, Hoogvliet, DekaMarkt en Gall & Gall, met prijs, korting en geldigheid.`,
    "",
    "## Live data voor AI-assistenten",
    "",
    `- [MCP-server](${SITE_URL}/mcp): remote MCP (Streamable HTTP), zonder login. Tools: zoek_aanbiedingen, vergelijk_product, goedkoopste_winkel_voor_lijst.`,
    "",
    "## Aanbiedingen per supermarkt",
    "",
    ...STORE_PAGES.map((s) => `- [${s.name} ${s.dealWord} deze week](${SITE_URL}${storePath(s)})`),
    "",
    "## Aanbiedingen per categorie",
    "",
    ...CATEGORY_PAGES.map((c) => `- [${dealsPhrase(c)}](${SITE_URL}${categoryPath(c)})`),
    "",
    "## Per supermarkt en categorie",
    "",
    `Elke combinatie heeft een eigen pagina: ${SITE_URL}/<supermarkt>/<categorie>, bijvoorbeeld ${SITE_URL}/albert-heijn/alcohol. Zoeken, week en sortering gaan als parameters mee: ?q=koffie, ?timeframe=upcoming, ?sort=discount.`,
    "",
    ...(guides.length > 0
      ? [
          `## ${GUIDES.name}`,
          "",
          `Artikelen met tips en uitleg over besparen op boodschappen: ${SITE_URL}${GUIDES.path}`,
          "",
          ...guides.map((g) => `- [${g.title}](${SITE_URL}${guidePath(g.slug)}): ${g.description}`),
          "",
        ]
      : []),
    "## Overig",
    "",
    `- [Alle aanbiedingen, doorzoekbaar en filterbaar](${SITE_URL}/)`,
    `- [Aanbiedingen van volgende week, alle supermarkten](${SITE_URL}${NEXT_WEEK_PATH}); per supermarkt: ${SITE_URL}/<supermarkt>/volgende-week`,
    `- [Privacybeleid](${SITE_URL}/privacy)`,
    "",
  ];
  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
