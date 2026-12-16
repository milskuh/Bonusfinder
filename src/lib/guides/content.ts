// src/lib/guides/content.ts
// Reads the Bespaargids posts: one Markdown file with YAML frontmatter per post
// in content/bespaargids (format: content/bespaargids/README.md). Server-only
// (node:fs). The pages are built at build time, so a post with bad frontmatter
// fails the build with the file name and the problem, and never reaches the
// site half-broken.
import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { Marked, type MarkedExtension } from "marked";
import { z } from "zod";
import { DESCRIPTION_MAX, SITE_URL } from "@/lib/config";
import { CATEGORY_PAGES, STORE_PAGES, type CategoryPage, type StorePage } from "@/lib/seo";
import { AUTHORS, DEFAULT_AUTHOR, getAuthor, type Author } from "./authors";
import { GUIDE_TOPICS, guidePath, type GuideTopicSlug } from "./config";

// The sitemap and llms.txt read this folder at runtime (they revalidate on the
// server): next.config.ts (outputFileTracingIncludes) deploys it with them.
export const GUIDES_DIR = path.join(process.cwd(), "content", "bespaargids");

/** Drafts (`draft: true`) are shown by `next dev` only: never built, listed or linked in production. */
const SHOW_DRAFTS = process.env.NODE_ENV !== "production";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Average Dutch reading speed, words per minute, for the "x min lezen" label. */
const WORDS_PER_MINUTE = 200;

export interface TocItem {
  id: string;
  text: string;
  level: 2 | 3;
}

export interface Guide {
  slug: string;
  title: string;
  description: string;
  /** Meta title without the brand, when it differs from the H1. */
  seoTitle?: string;
  /** Published, YYYY-MM-DD. */
  date: string;
  /** Last real content change, YYYY-MM-DD. */
  updated?: string;
  topic: GuideTopicSlug;
  /** From frontmatter `author` (src/lib/guides/authors.ts), else DEFAULT_AUTHOR. */
  author: Author;
  image?: { src: string; alt: string };
  /** Store pages the post links to in its "deze week" box. */
  stores: StorePage[];
  /** Category pages the post links to in its "deze week" box. */
  categories: CategoryPage[];
  /** `a` is plain text (for the FAQPage markup), `html` the same answer as shown. */
  faq: Array<{ q: string; a: string; html: string }>;
  draft: boolean;
  /** The body as HTML: headings carry ids, there is no H1 (the page has it). */
  html: string;
  toc: TocItem[];
  readingMinutes: number;
}

// ---------------------------------------------------------------------------
// Frontmatter
// ---------------------------------------------------------------------------

/** YAML turns 2026-12-11 into a Date, "2026-12-11" stays a string: both become "2026-12-11". */
const ymd = z.union([z.date(), z.string()]).transform((v, ctx) => {
  const s = v instanceof Date ? v.toISOString().slice(0, 10) : v.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(`${s}T00:00:00Z`))) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: `expected a date as YYYY-MM-DD, got "${String(v)}"` });
    return z.NEVER;
  }
  return s;
});

const storeSlugs = STORE_PAGES.map((s) => s.urlSlug);
const categorySlugs = CATEGORY_PAGES.map((c) => c.urlSlug);
const authorSlugs = AUTHORS.map((a) => a.slug);
const topicSlugs = GUIDE_TOPICS.map((t) => t.slug) as [GuideTopicSlug, ...GuideTopicSlug[]];

const frontmatterSchema = z
  .object({
    title: z.string().trim().min(10),
    description: z
      .string()
      .trim()
      .min(50)
      .max(DESCRIPTION_MAX, `at most ${DESCRIPTION_MAX} characters (Google cuts the rest)`),
    seoTitle: z.string().trim().min(10).optional(),
    slug: z.string().regex(SLUG_RE, "lower-case words joined by hyphens").optional(),
    date: ymd,
    updated: ymd.optional(),
    topic: z.enum(topicSlugs),
    author: z
      .enum(authorSlugs as [string, ...string[]], { message: `one of: ${authorSlugs.join(", ")} (src/lib/guides/authors.ts)` })
      .default(DEFAULT_AUTHOR),
    image: z
      .string()
      .refine((s) => s.startsWith("/") || s.startsWith("https://"), "a path under /public (/bespaargids/…) or an https URL")
      .optional(),
    imageAlt: z.string().trim().min(5).optional(),
    stores: z
      .array(z.enum(storeSlugs as [string, ...string[]], { message: `one of: ${storeSlugs.join(", ")}` }))
      .default([]),
    categories: z
      .array(z.enum(categorySlugs as [string, ...string[]], { message: `one of: ${categorySlugs.join(", ")}` }))
      .default([]),
    faq: z.array(z.object({ q: z.string().trim().min(5), a: z.string().trim().min(5) })).default([]),
    draft: z.boolean().default(false),
  })
  .refine((f) => !f.image || f.imageAlt, { message: "imageAlt is required when there is an image", path: ["imageAlt"] })
  .refine((f) => !f.updated || f.updated >= f.date, { message: "updated is before date", path: ["updated"] });

// ---------------------------------------------------------------------------
// Markdown → HTML
// ---------------------------------------------------------------------------

const escapeAttr = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Visible text of an HTML fragment (for the table of contents and FAQ markup). */
export function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** "Wat is 1+1 gratis?" → "wat-is-1-1-gratis"; accents dropped ("één" → "een"). */
export function slugify(s: string): string {
  return (
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "sectie"
  );
}

/**
 * Links to https://checkdebonus.nl/… become relative, so they also work on previews
 * and localhost. The old domain (bonusfinder.nu, the site's name until December
 * 2026) stays in the list, so an old link in a post still stays on the site.
 */
function localHref(href: string): string {
  const origins = [SITE_URL, "https://checkdebonus.nl", "https://www.checkdebonus.nl", "https://bonusfinder.nu", "https://www.bonusfinder.nu"];
  for (const origin of new Set(origins)) {
    if (href === origin) return "/";
    if (href.startsWith(`${origin}/`) || href.startsWith(`${origin}?`) || href.startsWith(`${origin}#`)) {
      return href.slice(origin.length);
    }
  }
  return href;
}

/** Links and images, shared by the body and the FAQ answers. */
const inlineRenderer: MarkedExtension["renderer"] = {
  link({ href, title, tokens }) {
    const inner = this.parser.parseInline(tokens);
    const url = localHref(href);
    const rel = /^https?:\/\//.test(url) ? ' rel="noopener"' : "";
    const t = title ? ` title="${escapeAttr(title)}"` : "";
    return `<a href="${escapeAttr(url)}"${t}${rel}>${inner}</a>`;
  },
  image({ href, title, text }) {
    const src = localHref(href);
    const t = title ? ` title="${escapeAttr(title)}"` : "";
    // With its size the browser keeps the image's room free before it loads,
    // so a jump to a section isn't pushed away by an image above it.
    const size = localImageSize(src);
    const wh = size ? ` width="${size.width}" height="${size.height}"` : "";
    return `<img src="${escapeAttr(src)}" alt="${escapeAttr(text)}"${t}${wh} loading="lazy" decoding="async">`;
  },
};

/** Width and height from an image file's header: GIF, PNG and JPEG; null for anything else. */
export function imageSize(b: Buffer): { width: number; height: number } | null {
  if (b.length >= 10 && b.toString("latin1", 0, 4) === "GIF8") {
    return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  }
  if (b.length >= 24 && b.readUInt32BE(0) === 0x89504e47) {
    return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    // Walk the JPEG segments to the first frame header (SOF0–SOF15, not DHT/JPG/DAC).
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (marker === 0xff) {
        i++;
        continue;
      }
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
      }
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}

const sizes = new Map<string, { width: number; height: number } | null>();

/** The size of an image under /public ("/bespaargids/…"), read once; null when it isn't there or isn't known. */
export function localImageSize(src: string): { width: number; height: number } | null {
  if (!src.startsWith("/") || src.startsWith("//")) return null;
  const file = decodeURIComponent(src.split(/[?#]/)[0]);
  if (!sizes.has(file)) {
    let size: { width: number; height: number } | null = null;
    try {
      size = imageSize(fs.readFileSync(path.join(process.cwd(), "public", file)));
    } catch {
      // Not in public/ (or not deployed with this server function): no size.
    }
    sizes.set(file, size);
  }
  return sizes.get(file)!;
}

const inlineMd = new Marked({ gfm: true, renderer: inlineRenderer });

/** One line of Markdown (a FAQ answer) as inline HTML: bold, links, no paragraphs. */
export const renderInline = (markdown: string) => inlineMd.parseInline(markdown, { async: false }) as string;

/**
 * The body as HTML, with its table of contents. A leading "# Title" is dropped
 * (the page renders the title as its one H1) and any other H1 becomes an H2.
 * H2 and H3 get ids for the table of contents and for links to a section.
 * Raw HTML in the Markdown is passed through: posts come from this repository.
 */
export function renderMarkdown(markdown: string): { html: string; toc: TocItem[] } {
  const toc: TocItem[] = [];
  const used = new Map<string, number>();
  const uniqueId = (text: string) => {
    const base = slugify(text);
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  };

  const md = new Marked({
    gfm: true,
    renderer: {
      ...inlineRenderer,
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        const level = Math.max(depth, 2);
        const text = plainText(inner);
        const id = uniqueId(text);
        if (level <= 3) toc.push({ id, text, level: level as 2 | 3 });
        return `<h${level} id="${id}">${inner}</h${level}>\n`;
      },
    },
  });

  const body = markdown.replace(/^\s*#\s+[^\n]*\n/, "");
  const html = (md.parse(body, { async: false }) as string)
    // Wide tables scroll inside the column instead of widening the page.
    .replace(/<table>/g, '<div class="guide-table-wrap"><table>')
    .replace(/<\/table>/g, "</table></div>");
  return { html, toc };
}

export function readingMinutes(markdown: string): number {
  const words = markdown
    .replace(/<[^>]*>/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_`|~-]/g, " ")
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

/** One post from its file name and contents. Throws, naming the file, when the frontmatter is wrong. */
export function parseGuide(fileName: string, raw: string): Guide {
  const { data, content } = matter(raw);
  const parsed = frontmatterSchema.safeParse(data);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join(".") || "frontmatter"}: ${i.message}`).join("\n");
    throw new Error(`Bespaargids: ${fileName} has invalid frontmatter:\n${problems}`);
  }
  const f = parsed.data;
  const slug = f.slug ?? fileName.replace(/\.md$/i, "");
  if (!SLUG_RE.test(slug)) {
    throw new Error(`Bespaargids: ${fileName}: the file name is not a valid slug; rename it or set "slug" (lower-case words joined by hyphens)`);
  }
  const { html, toc } = renderMarkdown(content);
  return {
    slug,
    title: f.title,
    description: f.description,
    seoTitle: f.seoTitle,
    date: f.date,
    updated: f.updated,
    topic: f.topic,
    author: getAuthor(f.author)!,
    image: f.image && f.imageAlt ? { src: f.image, alt: f.imageAlt } : undefined,
    stores: f.stores.map((s) => STORE_PAGES.find((p) => p.urlSlug === s)!),
    categories: f.categories.map((c) => CATEGORY_PAGES.find((p) => p.urlSlug === c)!),
    faq: f.faq.map(({ q, a }) => {
      const html = renderInline(a);
      return { q, a: plainText(html), html };
    }),
    draft: f.draft,
    html,
    toc,
    readingMinutes: readingMinutes(content),
  };
}

const byNewest = (a: Guide, b: Guide) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, "nl");

/** Every post file: *.md in content/bespaargids, except README.md and files starting with "_". */
function readAll(): Guide[] {
  if (!fs.existsSync(GUIDES_DIR)) return [];
  const files = fs
    .readdirSync(GUIDES_DIR)
    .filter((f) => f.toLowerCase().endsWith(".md") && f.toLowerCase() !== "readme.md" && !f.startsWith("_"));
  const guides = files.map((f) => parseGuide(f, fs.readFileSync(path.join(GUIDES_DIR, f), "utf8")));
  const seen = new Set<string>();
  for (const g of guides) {
    if (seen.has(g.slug)) throw new Error(`Bespaargids: two posts have the slug "${g.slug}"`);
    seen.add(g.slug);
  }
  const broken = linksToUnpublished(guides);
  if (broken.length > 0) {
    throw new Error(
      `Bespaargids: published posts link to posts that are missing or still a draft. Publish those first, or remove the links:\n${broken.map((b) => `  - ${b}`).join("\n")}`,
    );
  }
  return guides.sort(byNewest);
}

/** The other posts a post links to (/bespaargids/<slug>), from its body and FAQ answers. */
export function linkedGuideSlugs(g: Pick<Guide, "html" | "faq">): string[] {
  const html = g.html + g.faq.map((f) => f.html).join("");
  return [...new Set([...html.matchAll(/href="\/bespaargids\/([a-z0-9-]+)(?=["#?])/g)].map((m) => m[1]))];
}

/**
 * "<post> → /bespaargids/<slug>" for each link from a published post to a post
 * that is missing or a draft: such a link would be a 404 on the live site.
 * Drafts may link anywhere (they exist in `next dev` only).
 */
export function linksToUnpublished(guides: Guide[]): string[] {
  const published = new Set(guides.filter((g) => !g.draft).map((g) => g.slug));
  return guides
    .filter((g) => !g.draft)
    .flatMap((g) =>
      linkedGuideSlugs(g)
        .filter((s) => !published.has(s))
        .map((s) => `${g.slug} → ${guidePath(s)}`),
    );
}

// Parsed once per production server; re-read on every call in development so
// an edited post shows up on reload.
let cache: Guide[] | null = null;
const all = () => (process.env.NODE_ENV === "production" ? (cache ??= readAll()) : readAll());

/**
 * The posts, newest first. Drafts only in development, unless `includeDrafts`
 * is false: the sitemap, the RSS feed and llms.txt never list a draft.
 */
export function getGuides({ includeDrafts = SHOW_DRAFTS }: { includeDrafts?: boolean } = {}): Guide[] {
  return all().filter((g) => includeDrafts || !g.draft);
}

export function getGuide(slug: string): Guide | undefined {
  return getGuides().find((g) => g.slug === slug);
}

/** Up to `n` other posts: the same topic first, then the newest. */
export function relatedGuides(guide: Guide, n = 3): Guide[] {
  const others = getGuides().filter((g) => g.slug !== guide.slug);
  return [...others.filter((g) => g.topic === guide.topic), ...others.filter((g) => g.topic !== guide.topic)].slice(0, n);
}

/** The day a post last changed: its sitemap lastmod and schema dateModified. */
export const lastChanged = (g: Guide) => g.updated ?? g.date;

/** An author's posts, newest first; drafts as in getGuides. */
export function guidesBy(authorSlug: string, opts: { includeDrafts?: boolean } = {}): Guide[] {
  return getGuides(opts).filter((g) => g.author.slug === authorSlug);
}
