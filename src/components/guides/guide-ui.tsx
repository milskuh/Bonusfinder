// src/components/guides/guide-ui.tsx
// Building blocks of the Bespaargids pages (src/app/bespaargids): the post card,
// the author's byline and box, the breadcrumb trail and the box that sends
// readers on to this week's deals.
// Server components; the pages are static, built from content/bespaargids.
// Links don't prefetch: a burst of page prefetches overloads the database.
import Link from "next/link";
import { authorPath, initials, type Author } from "@/lib/guides/authors";
import { guidePath, topicLabel } from "@/lib/guides/config";
import type { Guide } from "@/lib/guides/content";
import { categoryPath, dealsPhrase, storePath, type CategoryPage, type StorePage } from "@/lib/seo";

/** "2026-12-11" → "11 december 2026". */
export function dateLabel(ymd: string): string {
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString("nl-NL", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** The raised surface the site's panels use, so text never sits on the logo backdrop. */
export const panelClass =
  "rounded-2xl border bg-[var(--surface-2)] shadow-[0_1px_2px_rgba(0,0,0,0.04),0_10px_26px_rgba(0,0,0,0.05)]";

const eyebrowClass = "text-xs font-semibold uppercase tracking-wide text-brand dark:text-brand-light";

export function TopicLabel({ guide }: { guide: Guide }) {
  return (
    <p className={eyebrowClass}>
      {topicLabel(guide.topic)}
      {guide.draft && (
        <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-amber-900 normal-case tracking-normal">
          Concept
        </span>
      )}
    </p>
  );
}

export function GuideMeta({ guide, showUpdated = false }: { guide: Guide; showUpdated?: boolean }) {
  return (
    <p className="text-sm text-muted-foreground">
      <time dateTime={guide.date}>{dateLabel(guide.date)}</time>
      {showUpdated && guide.updated && guide.updated !== guide.date && (
        <>
          {" · Bijgewerkt "}
          <time dateTime={guide.updated}>{dateLabel(guide.updated)}</time>
        </>
      )}
      {` · ${guide.readingMinutes} min lezen`}
    </p>
  );
}

/**
 * The author's face in a circle (their `avatar` crop, else the photo), or their
 * initials on the brand colour while there is no photo. Decorative: the name is
 * always next to it.
 */
export function AuthorAvatar({ author, size, priority = false }: { author: Author; size: number; priority?: boolean }) {
  const src = author.avatar ?? author.photo?.src;
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- a small local photo, stored near its display size
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 select-none items-center justify-center rounded-full bg-brand font-semibold text-white"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}
    >
      {initials(author.name)}
    </span>
  );
}

const authorLinkClass = "font-medium text-foreground underline-offset-2 hover:underline";

/** Under a post's title: who wrote it, when, and how long it takes to read. */
export function AuthorByline({ guide }: { guide: Guide }) {
  return (
    <div className="flex items-center gap-3">
      <AuthorAvatar author={guide.author} size={44} priority />
      <div className="min-w-0">
        <p className="text-sm text-foreground">
          {"Door "}
          <Link href={authorPath(guide.author.slug)} prefetch={false} rel="author" className={authorLinkClass}>
            {guide.author.name}
          </Link>
        </p>
        <GuideMeta guide={guide} showUpdated />
      </div>
    </div>
  );
}

/** The author's profiles elsewhere (LinkedIn), as links that say they leave the site. */
export function ProfileLinks({ author }: { author: Author }) {
  if (author.profiles.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {author.profiles.map((p) => (
        <li key={p.url}>
          <a href={p.url} rel="me noopener" className={chipClass}>
            {p.label}
            <span aria-hidden className="ml-1">
              ↗
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** At the end of a post: who wrote it, with a link to their page. */
export function AuthorBox({ author }: { author: Author }) {
  return (
    <aside aria-labelledby="over-de-auteur" className="mt-12 flex gap-4 rounded-xl bg-muted/60 p-5 sm:gap-5 sm:p-6">
      <AuthorAvatar author={author} size={64} />
      <div className="min-w-0">
        <h2 id="over-de-auteur" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Over de auteur
        </h2>
        <p className="mt-1 text-base">
          <Link href={authorPath(author.slug)} prefetch={false} rel="author" className={authorLinkClass}>
            {author.name}
          </Link>
        </p>
        <p className="mt-1 text-sm text-muted-foreground">{author.summary}</p>
        {author.profiles.length > 0 && (
          <div className="mt-3">
            <ProfileLinks author={author} />
          </div>
        )}
      </div>
    </aside>
  );
}

/**
 * A post in a list. The whole card is clickable (the title link stretches over
 * it), but only the title is a link, so screen readers hear it once.
 */
export function GuideCard({
  guide,
  featured = false,
  headingLevel = "h2",
}: {
  guide: Guide;
  featured?: boolean;
  headingLevel?: "h2" | "h3";
}) {
  const Heading = headingLevel;
  return (
    <article
      className={`${panelClass} group relative flex h-full flex-col overflow-hidden transition-shadow hover:shadow-md ${
        featured && guide.image ? "md:flex-row" : ""
      }`}
    >
      {guide.image && (
        // eslint-disable-next-line @next/next/no-img-element -- local or remote cover of unknown size
        <img
          src={guide.image.src}
          alt=""
          loading={featured ? "eager" : "lazy"}
          decoding="async"
          className={`aspect-[16/9] w-full object-cover ${featured ? "md:aspect-auto md:w-1/2" : ""}`}
        />
      )}
      <div className={`flex flex-1 flex-col ${featured ? "p-6 sm:p-8" : "p-5"}`}>
        <TopicLabel guide={guide} />
        <Heading
          className={
            featured
              ? "mt-2 text-2xl font-bold leading-tight tracking-tight text-foreground sm:text-3xl"
              : "mt-2 text-lg font-semibold leading-snug text-foreground"
          }
        >
          <Link
            href={guidePath(guide.slug)}
            prefetch={false}
            className="rounded-sm outline-none after:absolute after:inset-0 after:content-[''] group-hover:underline focus-visible:ring-2 focus-visible:ring-brand"
          >
            {guide.title}
          </Link>
        </Heading>
        <p className={`mt-2 text-muted-foreground ${featured ? "text-base" : "line-clamp-3 text-sm"}`}>
          {guide.description}
        </p>
        <div className="mt-auto pt-4">
          <GuideMeta guide={guide} />
        </div>
      </div>
    </article>
  );
}

export function Breadcrumbs({ items }: { items: Array<{ name: string; href?: string }> }) {
  return (
    <nav aria-label="Kruimelpad">
      <ol className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
        {items.map((item, i) => (
          <li key={item.name} className="flex items-center gap-1.5">
            {i > 0 && <span aria-hidden>›</span>}
            {item.href ? (
              <Link href={item.href} prefetch={false} className="hover:text-foreground hover:underline">
                {item.name}
              </Link>
            ) : (
              <span aria-current="page" className="text-foreground">
                {item.name}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

const chipClass =
  "inline-flex items-center rounded-full border bg-background px-3.5 py-1.5 text-sm font-medium text-foreground transition-colors hover:border-brand hover:text-brand dark:hover:text-brand-light";

/**
 * From reading to saving: the deal pages a post is about (frontmatter `stores`
 * and `categories`), else the whole feed. Every post links into the site's
 * money pages this way.
 */
export function DealsBox({ stores, categories }: { stores: StorePage[]; categories: CategoryPage[] }) {
  const specific = stores.length + categories.length > 0;
  return (
    <section aria-labelledby="deals-box" className={`${panelClass} mt-6 p-6 sm:p-8`}>
      <h2 id="deals-box" className="text-lg font-semibold tracking-tight text-foreground">
        Aanbiedingen van deze week
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {specific
          ? "Bekijk de actuele aanbiedingen die bij dit artikel horen."
          : "Vergelijk de aanbiedingen van alle supermarkten op één plek."}
      </p>
      <ul className="mt-4 flex flex-wrap gap-2">
        {stores.map((s) => (
          <li key={s.urlSlug}>
            <Link href={storePath(s)} prefetch={false} className={chipClass}>
              {s.name} {s.dealWord}
            </Link>
          </li>
        ))}
        {categories.map((c) => (
          <li key={c.urlSlug}>
            <Link href={categoryPath(c)} prefetch={false} className={chipClass}>
              {dealsPhrase(c)}
            </Link>
          </li>
        ))}
        <li>
          <Link
            href="/"
            prefetch={false}
            className="inline-flex items-center rounded-full bg-brand px-3.5 py-1.5 text-sm font-medium text-white transition-colors hover:bg-brand/90"
          >
            Alle aanbiedingen →
          </Link>
        </li>
      </ul>
    </section>
  );
}
