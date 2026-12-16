// Tests for the Bespaargids loader (lib/guides/content.ts): frontmatter checks
// fail loudly with the file name, the body never gets a second H1, headings get
// stable ids for the table of contents, and site links become relative. Also
// parses every real post in content/bespaargids, so a broken post fails `npm test`.
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { DESCRIPTION_MAX } from "@/lib/config";
import { STORE_PAGES } from "@/lib/seo";
import { AUTHORS, DEFAULT_AUTHOR, getAuthor, initials } from "./authors";
import {
  getGuides,
  linksToUnpublished,
  localImageSize,
  parseGuide,
  readingMinutes,
  renderMarkdown,
  slugify,
} from "./content";

const post = (front: string, body = "Inleiding.\n\n## Eerste\n\nTekst.") => `---\n${front}\n---\n\n${body}`;

const VALID = [
  'title: "Hoe werkt 1+1 gratis bij de supermarkt?"',
  'description: "Wat 1+1 gratis echt kost en wanneer het voordelig is, uitgelegd met rekenvoorbeelden voor je boodschappen."',
  "date: 2026-12-11",
  "topic: aanbiedingen",
].join("\n");

test("parses a valid post; the slug comes from the file name", () => {
  const g = parseGuide("hoe-werkt-1-1-gratis.md", post(VALID));
  assert.equal(g.slug, "hoe-werkt-1-1-gratis");
  assert.equal(g.date, "2026-12-11");
  assert.equal(g.topic, "aanbiedingen");
  assert.equal(g.draft, false);
  assert.deepEqual(g.stores, []);
  assert.match(g.html, /<h2 id="eerste">Eerste<\/h2>/);
});

test("a quoted date and a slug override are accepted", () => {
  const g = parseGuide("x.md", post(`${VALID.replace("date: 2026-12-11", 'date: "2026-12-11"')}\nslug: eigen-slug`));
  assert.equal(g.date, "2026-12-11");
  assert.equal(g.slug, "eigen-slug");
});

test("resolves store and category slugs to the site's pages", () => {
  const g = parseGuide("x.md", post(`${VALID}\nstores: [albert-heijn]\ncategories: [koffie]`));
  assert.equal(g.stores[0].name, "Albert Heijn");
  assert.equal(g.categories[0].urlSlug, "koffie");
});

test("bad frontmatter throws, naming the file and every problem", () => {
  assert.throws(
    () => parseGuide("kapot.md", post('title: "Te kort"\ntopic: onbekend\nstores: [nergens]')),
    (e: Error) =>
      e.message.includes("kapot.md") &&
      e.message.includes("description") &&
      e.message.includes("date") &&
      e.message.includes("topic") &&
      e.message.includes("stores"),
  );
});

test("a description longer than Google shows is rejected", () => {
  const long = VALID.replace(/description: ".*"/, `description: "${"a".repeat(160)}"`);
  assert.throws(() => parseGuide("x.md", post(long)), /description: at most 155/);
});

test("an image needs alt text, and updated can't be before date", () => {
  assert.throws(() => parseGuide("x.md", post(`${VALID}\nimage: /bespaargids/x.jpg`)), /imageAlt/);
  assert.throws(() => parseGuide("x.md", post(`${VALID}\nupdated: 2026-12-01`)), /updated is before date/);
});

test("a file name that isn't a slug is rejected", () => {
  assert.throws(() => parseGuide("Mijn Post.md", post(VALID)), /not a valid slug/);
});

test("a leading H1 is dropped and other H1s become H2s", () => {
  const { html } = renderMarkdown("# Titel\n\nIntro.\n\n# Losse kop\n\nTekst.");
  assert.doesNotMatch(html, /<h1/);
  assert.doesNotMatch(html, /Titel/);
  assert.match(html, /<h2 id="losse-kop">Losse kop<\/h2>/);
});

test("headings get unique, accent-free ids and fill the table of contents", () => {
  const { toc } = renderMarkdown("## Één tip\n\n### Detail\n\n## Één tip\n\n#### Diep");
  assert.deepEqual(toc, [
    { id: "een-tip", text: "Één tip", level: 2 },
    { id: "detail", text: "Detail", level: 3 },
    { id: "een-tip-2", text: "Één tip", level: 2 },
  ]);
  assert.equal(slugify("Wat is 1+1 gratis?"), "wat-is-1-1-gratis");
});

test("links to checkdebonus.nl become relative; external links get rel=noopener", () => {
  const { html } = renderMarkdown("[AH](https://checkdebonus.nl/albert-heijn) en [CB](https://www.consumentenbond.nl/)");
  assert.match(html, /<a href="\/albert-heijn">AH<\/a>/);
  assert.match(html, /<a href="https:\/\/www\.consumentenbond\.nl\/" rel="noopener">CB<\/a>/);
});

test("links to the old domain bonusfinder.nu also become relative", () => {
  const { html } = renderMarkdown("[AH](https://bonusfinder.nu/albert-heijn) en [J](https://www.bonusfinder.nu/jumbo)");
  assert.match(html, /<a href="\/albert-heijn">AH<\/a>/);
  assert.match(html, /<a href="\/jumbo">J<\/a>/);
});

test("tables are wrapped so they scroll instead of widening the page", () => {
  const { html } = renderMarkdown("| a | b |\n| --- | --- |\n| 1 | 2 |");
  assert.match(html, /<div class="guide-table-wrap"><table>/);
  assert.match(html, /<\/table><\/div>/);
});

test("FAQ answers render inline Markdown, with a plain-text copy for the schema", () => {
  const g = parseGuide("x.md", post(`${VALID}\nfaq:\n  - q: "Kan dat?"\n    a: "Ja, zie [de AH bonus](/albert-heijn)."`));
  assert.equal(g.faq[0].html, 'Ja, zie <a href="/albert-heijn">de AH bonus</a>.');
  assert.equal(g.faq[0].a, "Ja, zie de AH bonus.");
});

test("reading time is at least one minute", () => {
  assert.equal(readingMinutes("kort"), 1);
  assert.equal(readingMinutes(Array(1000).fill("woord").join(" ")), 5);
});

test("every post in content/bespaargids parses", () => {
  assert.doesNotThrow(() => getGuides({ includeDrafts: true }));
});

// Milan's rule (16 December 2026) for the brand in a post: "check de bonus" in
// running text, "Check de bonus" at the start of a sentence, "CheckDeBonus" in
// headings (FAQ questions included). Links follow the same rule. The domain stays
// checkdebonus.nl. Each helper returns one message per mention that breaks it.
const BRAND = /check\s*de\s*bonus(?!\.nl)/gi;
const stripTags = (html: string) => html.replace(/<[^>]*>/g, "");

function brandInText(text: string): string[] {
  const problems: string[] = [];
  for (const m of text.matchAll(BRAND)) {
    const lead = text.slice(0, m.index).trim();
    const want = lead === "" || /[.!?]["”')]*$/.test(lead) ? "Check de bonus" : "check de bonus";
    if (m[0] !== want) problems.push(`"${m[0]}" after "${lead.slice(-30)}" should be "${want}"`);
  }
  return problems;
}

function brandInHeading(text: string): string[] {
  return [...text.matchAll(BRAND)].filter((m) => m[0] !== "CheckDeBonus").map((m) => `"${m[0]}" in heading "${text}" should be "CheckDeBonus"`);
}

function brandProblems(html: string): string[] {
  const problems: string[] = [];
  for (const m of html.matchAll(/<(h[1-6])(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g)) problems.push(...brandInHeading(stripTags(m[2])));
  for (const m of html.matchAll(/<(p|li|td|th)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g)) problems.push(...brandInText(stripTags(m[2])));
  return problems;
}

test("the brand is check de bonus in text, Check de bonus at a sentence start, CheckDeBonus in headings", () => {
  assert.deepEqual(brandProblems('<h2 id="x">Wat CheckDeBonus niet doet</h2>'), []);
  assert.deepEqual(brandProblems('<p><a href="/">Check de bonus</a> zette de cijfers op een rij. Daarna telde check de bonus ze.</p>'), []);
  assert.deepEqual(brandProblems('<p>Er stonden op <a href="/">check de bonus</a> 84 acties. Check de bonus telde ze.</p>'), []);
  assert.deepEqual(brandProblems("<li><strong>Prijs per eenheid.</strong> Check de bonus rekent.</li>"), []);
  assert.deepEqual(brandProblems("<li><strong>Check de bonus.</strong> Handig.</li>"), []);
  assert.deepEqual(brandProblems("<p>Ga naar checkdebonus.nl voor de acties.</p>"), []);
  assert.equal(brandProblems("<h3>Wat Check de bonus niet doet</h3>").length, 1);
  assert.equal(brandProblems("<p>Er stonden op Check de bonus 84 acties.</p>").length, 1);
  assert.equal(brandProblems("<p>check de bonus telde ze.</p>").length, 1);
  assert.equal(brandProblems('<p>Er stonden op <a href="/">Checkdebonus</a> 84 acties.</p>').length, 1);
  assert.equal(brandProblems("<p>Kort. CheckDeBonus telde ze.</p>").length, 1);
});

test('every published post links "check de bonus" to the homepage, writes the brand by its place, and never uses the old name', () => {
  for (const g of getGuides({ includeDrafts: false })) {
    assert.match(g.html, /<a href="\/">[Cc]heck de bonus<\/a>/, `${g.slug}: link the first brand mention to the homepage, [check de bonus](/), or [Check de bonus](/) at the start of a sentence`);
    const problems = [
      ...brandProblems(g.html),
      ...brandInHeading(g.title),
      ...brandInText(g.description),
      ...g.faq.flatMap((f) => [...brandInHeading(f.q), ...brandInText(f.a)]),
    ];
    assert.deepEqual(problems, [], `${g.slug}: write the brand as check de bonus / Check de bonus / CheckDeBonus (headings)`);
    const text = [g.title, g.description, g.html, JSON.stringify(g.faq)].join("\n");
    assert.doesNotMatch(text, /bonusfinder/i, `${g.slug}: write "check de bonus", not the old name Bonusfinder`);
  }
});

test("a post without an author gets the default author; an unknown one is rejected", () => {
  assert.equal(parseGuide("x.md", post(VALID)).author.slug, DEFAULT_AUTHOR);
  assert.equal(parseGuide("x.md", post(`${VALID}\nauthor: ${DEFAULT_AUTHOR}`)).author.name, "Milan Sluijter");
  assert.throws(() => parseGuide("x.md", post(`${VALID}\nauthor: niemand`)), /author: one of: milan-sluijter/);
});

test("every author has a valid slug, a summary that fits a meta description and only local photos", () => {
  assert.ok(AUTHORS.some((a) => a.slug === DEFAULT_AUTHOR));
  for (const a of AUTHORS) {
    assert.match(a.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.ok(a.summary.length >= 50 && a.summary.length <= DESCRIPTION_MAX, `${a.slug}: summary is ${a.summary.length} characters`);
    for (const src of [a.photo?.src, a.avatar]) {
      assert.ok(!src || (src.startsWith("/bespaargids/auteurs/") && fs.existsSync(path.join("public", src))), `${a.slug}: ${src} is not in public/bespaargids/auteurs`);
    }
    assert.ok(!a.photo || a.photo.alt.length >= 10, `${a.slug}: the photo needs alt text`);
    for (const p of a.profiles) assert.match(p.url, /^https:\/\//);
  }
  assert.equal(initials("Milan Sluijter"), "MS");
  assert.equal(initials("Anna van der Berg"), "AB");
});

test("the store count in the bio matches the site's store pages", () => {
  // Gall & Gall is a drinks shop, named apart from the supermarkets (CLAUDE.md).
  const supermarkets = STORE_PAGES.filter((s) => s.urlSlug !== "gall-en-gall").length;
  const word = ["nul", "één", "twee", "drie", "vier", "vijf", "zes", "zeven", "acht", "negen", "tien", "elf", "twaalf"][supermarkets];
  const bio = getAuthor(DEFAULT_AUTHOR)!.bio.join(" ");
  assert.ok(bio.includes(`${word} supermarkten en Gall & Gall`), `the bio should say "${word} supermarkten en Gall & Gall"`);
});

test("images under /public get their width and height, so they keep their room before loading", () => {
  assert.deepEqual(localImageSize("/bespaargids/besparen-op-boodschappen/aanbiedingsweken-per-supermarkt.gif"), { width: 1440, height: 810 });
  assert.deepEqual(localImageSize("/bespaargids/auteurs/milan-sluijter-checkdebonus.jpg"), { width: 538, height: 610 });
  assert.deepEqual(localImageSize("/brand/checkdebonus-icon-512.png"), { width: 512, height: 512 });
  assert.equal(localImageSize("/bestaat/niet.gif"), null);
  assert.equal(localImageSize("https://example.com/x.gif"), null);
  const { html } = renderMarkdown("![Weken](/bespaargids/besparen-op-boodschappen/aanbiedingsweken-per-supermarkt.gif)");
  assert.match(html, /<img src="[^"]+" alt="Weken" width="1440" height="810" loading="lazy"/);
});

test("a published post may not link to a post that is missing or a draft", () => {
  const links = "Zie [deze](/bespaargids/concept), [die](/bespaargids/bestaat-niet#kop) en [de auteur](/bespaargids/auteur/milan-sluijter).";
  const published = parseGuide("gepubliceerd.md", post(VALID, links));
  const draft = parseGuide("concept.md", post(`${VALID}\ndraft: true`, "[terug](/bespaargids/gepubliceerd) en [nergens](/bespaargids/nergens)"));
  assert.deepEqual(linksToUnpublished([published, draft]), [
    "gepubliceerd → /bespaargids/concept",
    "gepubliceerd → /bespaargids/bestaat-niet",
  ]);
  const fixed = parseGuide("gepubliceerd.md", post(VALID, "Zie [de auteur](/bespaargids/auteur/milan-sluijter)."));
  assert.deepEqual(linksToUnpublished([fixed, draft]), []);
});
