// src/lib/guides/config.ts
// The Bespaargids: the site's articles (tips, explainers, how-tos) for organic
// search. Its name, path and topics live here so the pages, the menu, the
// footer, the sitemap, the RSS feed and llms.txt all agree. Free of the
// database and of node:fs, so client components can import it too. The posts
// themselves are Markdown files in content/bespaargids (see its README.md),
// read by ./content.ts.

export const GUIDES = {
  /** The section's name, in the menu, the H1 and the breadcrumbs. */
  name: "Bespaargids",
  /** Menu label when the site is switched to English (the articles stay Dutch). */
  nameEn: "Savings guide",
  path: "/bespaargids",
  /** Meta description of the overview page (at most DESCRIPTION_MAX characters). */
  description:
    "Tips en uitleg om slimmer boodschappen te doen: hoe supermarktaanbiedingen werken, hoe je prijzen vergelijkt en hoe je bespaart op je boodschappen.",
} as const;

/**
 * The topics a post can belong to (frontmatter `topic`). One per post; shown as
 * its label and used to pick related posts. Add a line to add a topic. A slug
 * that a published post uses must not be removed or renamed.
 */
export const GUIDE_TOPICS = [
  { slug: "besparen", label: "Besparen op boodschappen" },
  { slug: "aanbiedingen", label: "Aanbiedingen uitgelegd" },
  { slug: "supermarkten", label: "Supermarkten" },
  { slug: "koken", label: "Goedkoop koken" },
] as const;

export type GuideTopicSlug = (typeof GUIDE_TOPICS)[number]["slug"];

export const topicLabel = (slug: GuideTopicSlug) => GUIDE_TOPICS.find((t) => t.slug === slug)?.label ?? slug;

/** One post: /bespaargids/<slug>. */
export const guidePath = (slug: string) => `${GUIDES.path}/${slug}`;

/** The RSS feed of all published posts. */
export const GUIDES_FEED_PATH = `${GUIDES.path}/rss.xml`;
