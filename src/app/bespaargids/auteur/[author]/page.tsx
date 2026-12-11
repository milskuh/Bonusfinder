// /bespaargids/auteur/<slug>: who writes the Bespaargids. Their photo, role,
// bio and profiles (src/lib/guides/authors.ts) and their posts, with a
// ProfilePage markup that the posts' BlogPosting author points to. Static; any
// other slug is a 404. Noindex while the author has no published post.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/seo/json-ld";
import {
  AuthorAvatar,
  Breadcrumbs,
  GuideCard,
  ProfileLinks,
  panelClass,
} from "@/components/guides/guide-ui";
import { APP_NAME } from "@/lib/config";
import { AUTHORS, authorPath, getAuthor } from "@/lib/guides/authors";
import { GUIDES, guidePath } from "@/lib/guides/config";
import { guidesBy } from "@/lib/guides/content";
import { robotsFor } from "@/lib/indexability";
import { metaTitle, openGraphFor } from "@/lib/seo";
import { breadcrumbLd, profilePageLd } from "@/lib/structured-data";

export const dynamic = "force-static";
export const dynamicParams = false;

type Props = { params: Promise<{ author: string }> };

export function generateStaticParams() {
  return AUTHORS.map((a) => ({ author: a.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const a = getAuthor((await params).author);
  if (!a) return {};
  const title = metaTitle(`${a.name}, auteur van de ${GUIDES.name}`, a.name);
  const path = authorPath(a.slug);
  return {
    title: { absolute: title },
    description: a.summary,
    alternates: { canonical: path },
    openGraph: {
      ...openGraphFor({ title, description: a.summary, path, imagePath: `${path}/opengraph-image` }),
      type: "profile",
    },
    robots: robotsFor({ kind: "author", posts: guidesBy(a.slug, { includeDrafts: false }).length }),
  };
}

export default async function AuthorPage({ params }: Props) {
  const a = getAuthor((await params).author);
  if (!a) notFound();

  const path = authorPath(a.slug);
  const posts = guidesBy(a.slug);
  const published = posts.filter((g) => !g.draft);

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
      <JsonLd
        data={[
          profilePageLd(
            a,
            published.map((g) => ({ title: g.title, path: guidePath(g.slug), datePublished: g.date })),
          ),
          breadcrumbLd([
            { name: APP_NAME, path: "/" },
            { name: GUIDES.name, path: GUIDES.path },
            { name: a.name, path },
          ]),
        ]}
      />

      <div className="mx-auto max-w-3xl">
        <Breadcrumbs items={[{ name: APP_NAME, href: "/" }, { name: GUIDES.name, href: GUIDES.path }, { name: a.name }]} />

        <section className={`${panelClass} mt-4 px-5 py-8 sm:px-10 sm:py-10`}>
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:gap-8">
            {a.photo ? (
              // eslint-disable-next-line @next/next/no-img-element -- a local portrait, stored at about 2.5× its display size
              <img
                src={a.photo.src}
                alt={a.photo.alt}
                width={a.photo.width}
                height={a.photo.height}
                fetchPriority="high"
                className="h-auto w-44 shrink-0 rounded-2xl object-cover sm:w-52"
              />
            ) : (
              <AuthorAvatar author={a} size={128} priority />
            )}
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-brand dark:text-brand-light">
                Auteur
              </p>
              <h1 className="mt-1 text-3xl font-bold leading-tight tracking-tight text-foreground sm:text-4xl">
                {a.name}
              </h1>
              <p className="mt-1 text-base text-muted-foreground">{a.role}</p>
              <div className="mt-5 space-y-4 text-base leading-relaxed text-foreground">
                {a.bio.map((p) => (
                  <p key={p}>{p}</p>
                ))}
              </div>
              {a.profiles.length > 0 && (
                <div className="mt-6">
                  <ProfileLinks author={a} />
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      <section aria-labelledby="author-posts" className="mx-auto mt-10 max-w-3xl">
        <h2 id="author-posts" className="text-xl font-semibold tracking-tight text-foreground">
          Artikelen van {a.name}
        </h2>
        {posts.length > 0 ? (
          <ul className="mt-4 grid gap-6 sm:grid-cols-2">
            {posts.map((g) => (
              <li key={g.slug}>
                <GuideCard guide={g} headingLevel="h3" />
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-muted-foreground">Hier verschijnen binnenkort de eerste artikelen.</p>
        )}
      </section>
    </main>
  );
}
