// /bespaargids/<slug>: one post. Built at build time from its Markdown file in
// content/bespaargids; any other slug is a 404 (dynamicParams = false). Drafts
// exist in `next dev` only, with noindex.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/seo/json-ld";
import {
  AuthorBox,
  AuthorByline,
  Breadcrumbs,
  DealsBox,
  GuideCard,
  TopicLabel,
  panelClass,
} from "@/components/guides/guide-ui";
import styles from "@/components/guides/guide-prose.module.css";
import { GuideTocButton, GuideTocSidebar, type TocEntry } from "@/components/guides/guide-toc";
import { APP_NAME, SITE_URL, TITLE_MAX, TITLE_SEPARATOR } from "@/lib/config";
import { GUIDES, GUIDES_FEED_PATH, guidePath, topicLabel } from "@/lib/guides/config";
import { getGuide, getGuides, lastChanged, relatedGuides, type Guide } from "@/lib/guides/content";
import { robotsFor } from "@/lib/indexability";
import { articleLd, breadcrumbLd, faqLd } from "@/lib/structured-data";

export const dynamic = "force-static";
export const dynamicParams = false;

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return getGuides().map((g) => ({ slug: g.slug }));
}

/** "<title> | Check de bonus" when that fits in TITLE_MAX, else the title alone. */
function metaTitleFor(g: Guide): string {
  const base = g.seoTitle ?? g.title;
  const branded = `${base}${TITLE_SEPARATOR}${APP_NAME}`;
  return branded.length <= TITLE_MAX ? branded : base;
}

const FAQ_ID = "veelgestelde-vragen";
const TOC_ID = "inhoud";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const g = getGuide((await params).slug);
  if (!g) return {};
  const title = metaTitleFor(g);
  const path = guidePath(g.slug);
  return {
    title: { absolute: title },
    description: g.description,
    alternates: {
      canonical: path,
      types: { "application/rss+xml": [{ url: GUIDES_FEED_PATH, title: `${GUIDES.name} | ${APP_NAME}` }] },
    },
    // og:image comes from ./opengraph-image.tsx (the post's title on the brand colours).
    openGraph: {
      title,
      description: g.description,
      url: path,
      siteName: APP_NAME,
      locale: "nl_NL",
      type: "article",
      publishedTime: g.date,
      modifiedTime: lastChanged(g),
      section: topicLabel(g.topic),
    },
    robots: robotsFor({ kind: "guide", draft: g.draft }),
  };
}

export default async function GuidePage({ params }: Props) {
  const g = getGuide((await params).slug);
  if (!g) notFound();

  const path = guidePath(g.slug);
  const related = relatedGuides(g);
  // The table of contents: the body's H2s, plus the FAQ below it. Shown from
  // three entries: at the top of the article below lg, beside it from lg up,
  // and behind the "Inhoud" button once the top list is out of view.
  const toc: TocEntry[] = [
    ...g.toc.filter((t) => t.level === 2).map(({ id, text }) => ({ id, text })),
    ...(g.faq.length > 0 ? [{ id: FAQ_ID, text: "Veelgestelde vragen" }] : []),
  ];
  const hasToc = toc.length >= 3;
  const image = g.image
    ? g.image.src.startsWith("/")
      ? `${SITE_URL}${g.image.src}`
      : g.image.src
    : `${SITE_URL}${path}/opengraph-image`;

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
      <JsonLd
        data={[
          articleLd({
            title: g.title,
            description: g.description,
            path,
            datePublished: g.date,
            dateModified: lastChanged(g),
            image,
            section: topicLabel(g.topic),
            author: g.author,
          }),
          breadcrumbLd([
            { name: APP_NAME, path: "/" },
            { name: GUIDES.name, path: GUIDES.path },
            { name: g.title, path },
          ]),
          ...(g.faq.length > 0 ? [faqLd(g.faq.map(({ q, a }) => ({ q, a })))] : []),
        ]}
      />

      <div
        className={`mx-auto max-w-3xl ${
          hasToc ? "lg:grid lg:max-w-none lg:grid-cols-[minmax(0,48rem)_15rem] lg:justify-center lg:gap-10" : ""
        }`}
      >
        <div className="min-w-0">
          <Breadcrumbs items={[{ name: APP_NAME, href: "/" }, { name: GUIDES.name, href: GUIDES.path }]} />

          {/* The posts are Dutch, also when the site is switched to English (and hyphenation needs the language). */}
          <article lang="nl" className={`${panelClass} mt-4 px-5 py-8 sm:px-10 sm:py-10`}>
            <header>
              <TopicLabel guide={g} />
              <h1 className="mt-2 hyphens-auto break-words text-3xl font-bold leading-tight tracking-tight text-foreground sm:text-4xl">
                {g.title}
              </h1>
              <div className="mt-5">
                <AuthorByline guide={g} />
              </div>
            </header>

            {g.image && (
              // eslint-disable-next-line @next/next/no-img-element -- local or remote cover of unknown size
              <img
                src={g.image.src}
                alt={g.image.alt}
                className="mt-6 aspect-[16/9] w-full rounded-xl object-cover"
                fetchPriority="high"
              />
            )}

            {hasToc && (
              <nav id={TOC_ID} aria-labelledby="toc-title" className="mt-8 scroll-mt-6 rounded-xl bg-muted/60 p-5 lg:hidden">
                <p id="toc-title" className="text-sm font-semibold text-foreground">
                  In dit artikel
                </p>
                <ol className="mt-2 space-y-1.5 text-sm">
                  {toc.map((t) => (
                    <li key={t.id}>
                      <a href={`#${t.id}`} className="text-muted-foreground hover:text-foreground hover:underline">
                        {t.text}
                      </a>
                    </li>
                  ))}
                </ol>
              </nav>
            )}

            <div className={`${styles.prose} mt-8`} dangerouslySetInnerHTML={{ __html: g.html }} />

            {g.faq.length > 0 && (
              <section aria-labelledby={FAQ_ID} className={`${styles.prose} mt-12`}>
                <h2 id={FAQ_ID}>Veelgestelde vragen</h2>
                {g.faq.map((f) => (
                  <div key={f.q}>
                    <h3>{f.q}</h3>
                    <p dangerouslySetInnerHTML={{ __html: f.html }} />
                  </div>
                ))}
              </section>
            )}

            <AuthorBox author={g.author} />
          </article>

          <DealsBox stores={g.stores} categories={g.categories} />

          {related.length > 0 && (
            <section aria-labelledby="related" className="mt-10">
              <h2 id="related" className="text-xl font-semibold tracking-tight text-foreground">
                Lees ook
              </h2>
              <ul className="mt-4 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {related.map((r) => (
                  <li key={r.slug}>
                    <GuideCard guide={r} headingLevel="h3" />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {hasToc && (
          <>
            {/* Starts level with the article panel, below the breadcrumbs. */}
            <aside className="hidden lg:block lg:pt-9">
              <GuideTocSidebar items={toc} />
            </aside>
            <GuideTocButton items={toc} anchorId={TOC_ID} />
          </>
        )}
      </div>
    </main>
  );
}
