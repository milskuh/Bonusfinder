// /bespaargids/rss.xml: RSS 2.0 feed of the published posts, newest first, so
// feed readers and aggregators pick up a new post. Built at build time.
import { APP_NAME, SITE_URL } from "@/lib/config";
import { GUIDES, GUIDES_FEED_PATH, guidePath } from "@/lib/guides/config";
import { getGuides } from "@/lib/guides/content";

export const dynamic = "force-static";

const xml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const rfc822 = (ymd: string) => new Date(`${ymd}T08:00:00Z`).toUTCString();

export function GET(): Response {
  const guides = getGuides({ includeDrafts: false });
  const items = guides.map((g) => {
    const url = `${SITE_URL}${guidePath(g.slug)}`;
    return [
      "    <item>",
      `      <title>${xml(g.title)}</title>`,
      `      <link>${url}</link>`,
      `      <guid isPermaLink="true">${url}</guid>`,
      `      <description>${xml(g.description)}</description>`,
      `      <dc:creator>${xml(g.author.name)}</dc:creator>`,
      `      <pubDate>${rfc822(g.date)}</pubDate>`,
      "    </item>",
    ].join("\n");
  });
  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">',
    "  <channel>",
    `    <title>${xml(`${GUIDES.name} | ${APP_NAME}`)}</title>`,
    `    <link>${SITE_URL}${GUIDES.path}</link>`,
    `    <description>${xml(GUIDES.description)}</description>`,
    "    <language>nl-NL</language>",
    `    <atom:link href="${SITE_URL}${GUIDES_FEED_PATH}" rel="self" type="application/rss+xml"/>`,
    ...(guides[0] ? [`    <lastBuildDate>${rfc822(guides[0].updated ?? guides[0].date)}</lastBuildDate>`] : []),
    ...items,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
  return new Response(body, {
    headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
