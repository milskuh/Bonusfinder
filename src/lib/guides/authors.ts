// src/lib/guides/authors.ts
// The people who write the Bespaargids. A post names its author in frontmatter
// (`author`, default DEFAULT_AUTHOR); the post shows a byline and an "Over de
// auteur" box, its BlogPosting markup names the person, and each author has a
// page at /bespaargids/auteur/<slug> with a ProfilePage markup. Free of node:fs,
// so client components can import it too.
//
// Only facts the person supplied go here (CLAUDE.md: never fill in personal
// details yourself). Claims about the site in a bio must match the code:
// content.test.ts checks the store count.
import { GUIDES } from "./config";

export interface Author {
  slug: string;
  name: string;
  /** Under the name, and the schema jobTitle. */
  role: string;
  /**
   * One sentence for the "Over de auteur" box under each post and the meta
   * description of the author page: 50 to DESCRIPTION_MAX characters.
   */
  summary: string;
  /** The author page's text, one string per paragraph. */
  bio: string[];
  /**
   * Portrait under /public/bespaargids/auteurs, shown whole on the author page
   * and as the schema image. Without one the page shows the initials.
   */
  photo?: { src: string; width: number; height: number; alt: string };
  /** Square crop of the face for the small round avatar (192 × 192); else the photo is cropped. */
  avatar?: string;
  /** Profiles elsewhere, LinkedIn first: links on the author page and the schema sameAs. */
  profiles: Array<{ label: string; url: string }>;
}

export const AUTHORS: readonly Author[] = [
  {
    slug: "milan-sluijter",
    name: "Milan Sluijter",
    role: "Oprichter en maker van check de bonus",
    summary:
      "Milan Sluijter is de oprichter en maker van check de bonus, de site die de aanbiedingen van Nederlandse supermarkten op één plek vergelijkt.",
    bio: [
      "Ik begon check de bonus toen ik beter op mijn boodschappenuitgaven ging letten. Folder na folder doorbladeren kostte veel tijd, en de meeste websites gaven me niet in één keer de aanbiedingen van de supermarkten waar ik zelf kom.",
      "Mijn moeder is gek op koopjes en pluisde altijd de foldertjes door. Voor haar bouwde ik de eerste versie: één overzicht, zodat ze niet meer hoefde te zoeken.",
      "Daarna ben ik blijven bouwen. Check de bonus haalt nu meerdere keren per dag de aanbiedingen op van acht supermarkten en Gall & Gall, en houdt de prijsgeschiedenis bij.",
      "Hieronder vind je de artikelen die ik schrijf.",
    ],
    photo: {
      src: "/bespaargids/auteurs/milan-sluijter-checkdebonus.jpg",
      width: 538,
      height: 610,
      alt: "Milan Sluijter voor een banner van checkdebonus.nl over supermarktaanbiedingen",
    },
    avatar: "/bespaargids/auteurs/milan-sluijter-checkdebonus-avatar.jpg",
    profiles: [{ label: "LinkedIn", url: "https://www.linkedin.com/in/milan-sluyter-6235ab261/" }],
  },
];

/** The author of a post that names none. */
export const DEFAULT_AUTHOR = "milan-sluijter";

export const getAuthor = (slug: string) => AUTHORS.find((a) => a.slug === slug);

/** An author's page: /bespaargids/auteur/<slug>. */
export const authorPath = (slug: string) => `${GUIDES.path}/auteur/${slug}`;

/** "Milan Sluijter" → "MS", for the avatar of an author without a photo. */
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase())
    .filter((_, i, all) => i === 0 || i === all.length - 1)
    .join("");
