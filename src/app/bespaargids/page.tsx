// /bespaargids: the overview of all posts, newest first (the newest one large).
// Static: built from content/bespaargids at build time. While there is no
// published post the page says so and is noindex (getIndexability).
import type { Metadata } from "next";
import { JsonLd } from "@/components/seo/json-ld";
import { Breadcrumbs, DealsBox, GuideCard } from "@/components/guides/guide-ui";
import { APP_NAME } from "@/lib/config";
import { GUIDES, GUIDES_FEED_PATH, guidePath } from "@/lib/guides/config";
import { getGuides } from "@/lib/guides/content";
import { robotsFor } from "@/lib/indexability";
import { metaTitle, openGraphFor } from "@/lib/seo";
import { blogLd, breadcrumbLd } from "@/lib/structured-data";

export const dynamic = "force-static";

const title = metaTitle("Bespaargids: besparen op je boodschappen", GUIDES.name);

export function generateMetadata(): Metadata {
  return {
    title: { absolute: title },
    description: GUIDES.description,
    alternates: {
      canonical: GUIDES.path,
      types: { "application/rss+xml": [{ url: GUIDES_FEED_PATH, title: `${GUIDES.name} | ${APP_NAME}` }] },
    },
    openGraph: openGraphFor({
      title,
      description: GUIDES.description,
      path: GUIDES.path,
      imagePath: `${GUIDES.path}/opengraph-image`,
    }),
    robots: robotsFor({ kind: "guides", empty: getGuides().length === 0 }),
  };
}

export default function GuidesPage() {
  const guides = getGuides();
  const [featured, ...rest] = guides;

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
      <JsonLd
        data={[
          breadcrumbLd([
            { name: APP_NAME, path: "/" },
            { name: GUIDES.name, path: GUIDES.path },
          ]),
          blogLd({
            name: GUIDES.name,
            description: GUIDES.description,
            path: GUIDES.path,
            posts: guides.map((g) => ({ title: g.title, path: guidePath(g.slug), datePublished: g.date })),
          }),
        ]}
      />
      <Breadcrumbs items={[{ name: APP_NAME, href: "/" }, { name: GUIDES.name }]} />

      <header className="mt-4 max-w-2xl">
        <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">{GUIDES.name}</h1>
        <p className="mt-3 text-base leading-relaxed text-muted-foreground sm:text-lg">
          Tips en uitleg om slimmer boodschappen te doen: hoe aanbiedingen werken, hoe je prijzen vergelijkt en hoe je
          meer overhoudt van je boodschappenbudget.
        </p>
      </header>

      {featured ? (
        <>
          <div className="mt-8">
            <GuideCard guide={featured} featured />
          </div>
          {rest.length > 0 && (
            <ul className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {rest.map((g) => (
                <li key={g.slug}>
                  <GuideCard guide={g} />
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="mt-8 rounded-2xl border border-dashed p-8 text-center text-muted-foreground">
          Hier verschijnen binnenkort de eerste artikelen.
        </p>
      )}

      <div className="mx-auto max-w-3xl">
        <DealsBox stores={[]} categories={[]} />
      </div>
    </main>
  );
}
