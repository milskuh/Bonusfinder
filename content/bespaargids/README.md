# Bespaargids posts

Every `.md` file in this folder is one post at `https://checkdebonus.nl/bespaargids/<file-name>`.
`README.md` and files whose name starts with `_` are skipped.

The pages are built at build time (`src/lib/guides/content.ts` reads this folder). A post
with wrong frontmatter **fails the build** with the file name and the problem, so nothing
half-broken goes live. Check locally with `npm run build` or `npm test`.

## Adding a post

1. Save it as `content/bespaargids/<slug>.md`. The file name is the URL: lower-case words
   joined by hyphens, no dates or stop words needed (`hoe-werkt-1-1-gratis.md`).
2. Put images in `public/bespaargids/<slug>/` and refer to them as `/bespaargids/<slug>/foto.jpg`.
   The cover image (frontmatter `image`) is `public/bespaargids/<slug>/cover.webp`, 1280 × 720, WebP.
3. Open a PR. The post shows up on `/bespaargids`, in the sitemap, the RSS feed
   (`/bespaargids/rss.xml`) and `llms.txt` once it is merged.

## Frontmatter

```yaml
---
title: "Hoe werkt 1+1 gratis bij de supermarkt?"   # required: the H1
description: "Wat 1+1 gratis echt kost, ..."        # required: meta description, 50–155 characters
date: 2026-12-11                                    # required: publication date, YYYY-MM-DD
topic: aanbiedingen                                 # required: besparen | aanbiedingen | supermarkten | koken
author: milan-sluijter                              # optional: default milan-sluijter
updated: 2026-12-20                                 # optional: last real content change
seoTitle: "1+1 gratis uitgelegd"                    # optional: meta title when it should differ from the H1
slug: hoe-werkt-1-1-gratis                          # optional: overrides the file name as URL
image: /bespaargids/hoe-werkt-1-1-gratis/cover.jpg  # optional: cover image (16:9 works best)
imageAlt: "Twee pakken koffie naast elkaar"         # required when there is an image
stores: [albert-heijn, jumbo]                       # optional: store pages to link to
categories: [koffie, zuivel]                        # optional: category pages to link to
faq:                                                # optional: shown below the post + FAQPage schema
  - q: "Is 1+1 gratis hetzelfde als 50% korting?"
    a: "Per stuk wel, maar alleen als je beide producten gebruikt."
draft: true                                         # optional: only visible in `npm run dev`
---
```

- **Meta title**: `<seoTitle or title> | Checkdebonus` when that fits in 60 characters, else
  the title alone.
- **`stores`** and **`categories`** use the URL slugs of the site's pages
  (`albert-heijn`, `jumbo`, `lidl`, `aldi`, `dirk`, `plus`, `hoogvliet`, `dekamarkt`,
  `gall-en-gall`; categories as in `CATEGORY_PAGES` in `src/lib/seo.ts`, e.g. `koffie`,
  `frisdrank`, `pasta-rijst`). They become the "Aanbiedingen van deze week" box under
  the post. Without them the box links to all offers.
- **Topics** are listed in `src/lib/guides/config.ts` (`GUIDE_TOPICS`). Add one there first.
- **Authors** are listed in `src/lib/guides/authors.ts` (name, role, bio, photo, LinkedIn).
  Each has a page at `/bespaargids/auteur/<slug>`; the post shows a byline under the title
  and an "Over de auteur" box at the end, and its schema names the author as a Person.
  Author photos go in `public/bespaargids/auteurs/`: the portrait as `<slug>.jpg` and a
  square crop of the face as `<slug>-avatar.jpg` (192 × 192) for the round avatar.

## Body

Plain Markdown (GitHub flavour: tables, lists, links, images).

- Don't repeat the title as `# Heading`: a leading H1 is dropped, the page already has it.
  Start sections with `##`, sub-sections with `###`.
- Three or more `##` sections get an "In dit artikel" table of contents (plus the FAQ):
  at the top of the article on small screens, with an "Inhoud" button that opens it once
  you have scrolled past; beside the article, marking the section being read, from 1024 px.
- Link to the site's own pages with relative links: `[AH bonus](/albert-heijn)`,
  `[koffie aanbiedingen](/koffie)`. Absolute `https://checkdebonus.nl/...` links are made
  relative automatically.
- A **published** post may only link to published posts (`/bespaargids/<slug>`): a link to
  a draft or to a post that doesn't exist yet fails the build. Drafts may link ahead.
- Images under `public/` get their width and height automatically. Animated GIFs are
  served as they are: don't convert them or run them through an optimiser, or a GIF that
  plays once may start looping. `[![alt](/x.gif)](/x.gif)` makes it tappable at full size.
- HTML is allowed, but keep to Markdown where you can so the site's styling applies.

## House rules (CLAUDE.md)

- In a post the brand is "check de bonus" (Milan, 16 December 2026): "check de bonus" in
  running text ("stonden op [check de bonus](/) 84 acties"), "Check de bonus" at the start of a
  sentence, and "CheckDeBonus" in headings, FAQ questions included. Links follow the same rule.
  The domain stays checkdebonus.nl (no spaces), but don't call the site by its domain in a
  post. `npm test` checks this for every published post.
- The first mention in the body links to the homepage, so every post links to `/` at least once
  with the brand as its anchor. The site was called Bonusfinder until December 2026; don't use
  that name.
- Every number must be traceable to a week and a count in the data; never invent figures,
  quotes or facts about how the site works.
- Keep Gall & Gall apart when comparing supermarkets: it is a drinks shop.
- Personal details of an author (bio, photo, profiles) only as they supplied them; what is
  missing stays `TODO(Milan)`. Posts are published by "Checkdebonus" as an organisation.
