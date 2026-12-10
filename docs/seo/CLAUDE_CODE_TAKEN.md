# Bonusfinder SEO/AEO/GEO: taken voor Claude Code

Dit bestand is de werkinstructie. De achtergrond en het bewijs per bevinding staan in `SEO_AUDIT_RAPPORT.md` (uitgebreid) en `SEO_AUDIT_ONE_PAGER.md` (samenvatting), naast dit bestand. De ID's (T1, A2, O2 ...) verwijzen naar dat rapport.

Audit uitgevoerd op 7 december 2026 op de live site https://bonusfinder.nu, van buitenaf. Het rapport beschrijft wat een crawler ziet, niet hoe de code in elkaar zit.

## Hoe je dit gebruikt

Plak dit in Claude Code, in de root van de Bonusfinder-repo:

> Lees `docs/seo/CLAUDE_CODE_TAKEN.md` en `docs/seo/SEO_AUDIT_RAPPORT.md`. Verken eerst de codebase en vertel me per taak in fase 1 welke bestanden je zou aanpassen. Wacht op mijn akkoord voordat je begint. Werk daarna één taak per commit af, en draai na elke taak de controle die erbij staat.

## Wat van buitenaf is waargenomen over de stack

Controleer dit in de code; het is afgeleid uit de HTML en netwerkverzoeken.

- Next.js met App Router (`/_next/static/`, `self.__next_f` RSC-payload), gehost op Vercel.
- Clerk voor inloggen (`clerk.bonusfinder.nu`).
- Aanbiedingen komen uit `GET /api/offers?sort=newest&pageSize=24&supermarkets=ah&categories=GROENTE,...&page=2`. Daarnaast `GET /api/supermarkets`.
- Landingspagina's renderen de eerste 24 resultaten server-side; de rest laadt client-side bij scrollen. De homepage rendert er 0. De carrousel "Top deals deze week" rendert op geen enkele pagina server-side.
- Structured data per landingspagina: BreadcrumbList, CollectionPage met ItemList van Product/Offer, FAQPage. Homepage: WebSite en Organization.
- `/sitemap.xml` (146 URL's) en `/robots.txt` worden gegenereerd; `lastmod` is het moment van opvragen.

## Regels voor dit werk

1. **Niets weghalen wat nu werkt.** Titles, descriptions, canonicals, noindex-logica voor dunne combinaties, 404-afhandeling, interne links en de bestaande structured data blijven werken. Zie "Wat al goed staat" in het rapport.
2. **Geen feiten verzinnen.** Naam, e-mailadres, KvK-nummer, oprichtingsdatum, profiel-URL's en de uitspraak over onafhankelijkheid komen van de eigenaar. Zet een duidelijke placeholder (`TODO(eigenaar): ...`) en meld het, in plaats van iets in te vullen.
3. **Eén bron voor vaste feiten** (E7): aantal winkels, update-frequentie (drie keer per dag), lijst van winkels. Homepage, FAQ, llms.txt en methodepagina lezen uit dezelfde constante.
4. **Tekstregels voor alle gegenereerde zinnen** (intro's, FAQ-antwoorden, cijferzinnen):
   - de eerste zin is compleet, maximaal 160 tekens, en noemt het onderwerp (winkel, categorie) bij naam;
   - geen opener als "In deze sectie", "Het is belangrijk", en geen opener met "Dit", "Het", "Deze";
   - geen ruwe data in lopende tekst: geen sterretjes, geen actielabels als productnaam ("OP=OP SINT"), bij "2 voor 2,49" de actietekst noemen in plaats van alleen de prijs;
   - schrijf "Bonusfinder" overal op dezelfde manier.
5. **Nederlandse koppen moeten grammaticaal kloppen** (O9): leg per categorie een vaste leesbare vorm vast in plaats van `${categorie} aanbiedingen`.

## Fase 1: snelle correcties

| # | ID | Taak | Acceptatiecriterium |
| --- | --- | --- | --- |
| 1.1 | E1 | Privacybeleid: vervang de drie zichtbare placeholders "[vul in: ...]" | Geen tekst "[vul in" meer op /privacy. Ontbrekende gegevens als `TODO(eigenaar)` in code, niet op de pagina zonder overleg |
| 1.2 | E3 | Contact-e-mailadres in de footer, plus de regel "Fout gezien in een aanbieding? Meld het." | Footer toont een `mailto:`-link op elke pagina |
| 1.3 | T4 | Permanente redirect van www.bonusfinder.nu naar bonusfinder.nu (Vercel-domeininstelling of `next.config` redirect met host-match) | `curl -sI https://www.bonusfinder.nu/albert-heijn` geeft 301 of 308 met `location: https://bonusfinder.nu/albert-heijn` |
| 1.4 | T3, T14 | robots.txt: `Allow: /api/offers` boven `Disallow: /api/`; `Host:`-regel weg. Sitemap: `changefreq` en `priority` weg | Zie de robots.txt hieronder |
| 1.5 | A2, A3 | Herschrijf de FAQ-antwoordsjablonen (tabel hieronder). Pas zichtbare tekst en FAQPage-schema uit dezelfde functie aan | Elk antwoord bevat het kernwoord van de vraag en de winkel- of categorienaam; geen `*` in antwoorden |
| 1.6 | T12 | `/sign-in`, `/sign-up`, `/favorites`, `/basket`: `noindex` en geen canonical naar de homepage | `curl -s https://bonusfinder.nu/favorites \| grep -i 'noindex'` vindt de meta-tag |

### Gewenste robots.txt

```
User-agent: *
Allow: /
Allow: /api/offers
Disallow: /api/
Disallow: /mcp
Disallow: /sign-in
Disallow: /sign-up
Disallow: /basket
Disallow: /favorites

Sitemap: https://bonusfinder.nu/sitemap.xml
```

### FAQ-antwoordsjablonen

| Vraag | Nu | Gewenst sjabloon |
| --- | --- | --- |
| Wat is de grootste korting bij {winkel} deze week? | `{korting} korting op {product}.` | `De grootste korting bij {winkel} deze week is {korting} op {product}, geldig t/m {einddatum}.` |
| Waar is de korting op {categorie} het grootst? | `Bij {winkel}: {korting} korting op {product}.` | `De grootste korting op {categorie} deze week is {korting} op {product} bij {winkel}, voor {prijs} in plaats van {oude prijs}.` |
| Bij welke supermarkt is {categorie} deze week in de aanbieding? | `Deze week bij Dirk (17), Albert Heijn (16), ...` | `{Categorie} is deze week bij {n} supermarkten in de aanbieding: {totaal} acties, waarvan de meeste bij {winkel1} ({n1}) en {winkel2} ({n2}).` (eventueel gevolgd door de volledige lijst) |
| Staan de {winkel} aanbiedingen van volgende week al online? | `Nog niet. Zodra ...` | `De {winkel} aanbiedingen van volgende week staan nog niet online; {winkel} publiceert de nieuwe folder meestal op {dag}.` Alleen een dag noemen als die per winkel bekend is (AH: vrijdagmiddag rond 13:00 uur, volgens ah.nl) |
| Wat is de goedkoopste aanbieding bij {winkel}? | `OP=OP SINT voor € 0,80.` | `De goedkoopste aanbieding bij {winkel} deze week is {product} voor {prijs}.` Sla aanbiedingen zonder echte productnaam over; gebruik bij "x voor y" de actietekst |

Voorbeeld van de gewenste uitkomst (Albert Heijn, week 50): "De grootste korting bij Albert Heijn deze week is 50% op alle producten van De Vegetarische Slager, geldig t/m 13 december." (123 tekens)

## Fase 2: sjablonen op orde

| # | ID | Taak | Acceptatiecriterium |
| --- | --- | --- | --- |
| 2.1 | T1 | Homepage: render "Top deals" en de eerste 24 tot 48 resultaten server-side, net als de landingspagina's | `curl -s https://bonusfinder.nu/ \| grep -c '€'` is groter dan 0; productnamen uit de carrousel staan in de HTML |
| 2.2 | T2 | Landingspagina's: render alle aanbiedingen server-side, of voeg paginatie-URL's toe (`?pagina=2`) met gewone `<a href>`-links, eigen canonical per pagina en de pagina's in de sitemap. Render de carrousel server-side | Het aantal `<h3>`-productkaarten in de server-HTML van /albert-heijn is gelijk aan het aantal "actief", of alle pagina's zijn via links bereikbaar |
| 2.3 | T11 | ItemList in CollectionPage bevat alle weergegeven aanbiedingen | Aantal items in de ItemList gelijk aan het aantal kaarten in de HTML |
| 2.4 | T10 | `Offer.url` wijst naar de canonical pagina, niet naar `?q=` | Geen `?q=` meer in de JSON-LD |
| 2.5 | A1, O3, O8 | Antwoordblok onder de H1: twee tot drie zinnen met aantal aanbiedingen, weeknummer en datums, grootste korting. H1 bevat weeknummer en datums. Title houdt "deze week" | Voorbeeld onder dit overzicht. Eerste zin ≤ 160 tekens |
| 2.6 | A6 | "Laatst bijgewerkt" met `<time datetime>` bij de H1; `dateModified` in de CollectionPage-schema | Beide aanwezig en gelijk |
| 2.7 | O7 | Specifieke koppen: "De 12 scherpste {winkel} aanbiedingen van week {n}" en "Alle {aantal} {winkel} aanbiedingen" in plaats van "Top deals deze week" en "Resultaten" | Geen H2 "Resultaten" meer |
| 2.8 | G1, G4 | Twee tot drie cijferzinnen per pagina en een bronregel ("Bron: ah.nl, opgehaald {datum, tijd}") | Zichtbaar in de server-HTML |
| 2.9 | O9, O10 | Leesbare categorienamen in koppen; één title-patroon voor alle winkels | Geen "Vegetarisch aanbiedingen" of "Baby & kind aanbiedingen" meer |
| 2.10 | T5 | Sitemap `lastmod` = laatste wijziging van de aanbiedingen op die pagina | Twee keer opvragen geeft dezelfde `lastmod` zolang de data niet veranderde |
| 2.11 | O2 | Nieuwe route `/{winkel}/volgende-week` met eigen title, H1, canonical en sitemap-entry. Toon wanneer de folder verwacht wordt als hij er nog niet is, en zet de pagina dan niet op noindex | Negen nieuwe URL's in de sitemap, status 200 |
| 2.12 | T7, T8, T6 | Logo-achtergrond uit één set logo's met CSS-herhaling (nu 381 `<img>`-elementen per pagina) en de logo-preloads weg. Productfoto's krijgen `width`/`height`; eerste rij niet lazy, eerste foto `fetchpriority="high"`. Cookiebanner kleiner dan de eerste inhoud | Aantal `<img>` in de HTML van /albert-heijn daalt met honderden; daarna PageSpeed Insights mobiel meten |
| 2.13 | T9 | `og:image` per paginatype en `og:url` | Meta-tags aanwezig |
| 2.14 | E2, G3, E5, E4 | Pagina's /over-ons en /methode (tekst van de eigenaar; jij bouwt de route en de structuur). Organization-schema uitbreiden met `founder`, `sameAs`, `contactPoint` | Pagina's bestaan, staan in de sitemap en footer; persoonsgegevens alleen na invullen door de eigenaar |

### Voorbeeld winkelpagina na 2.5 tot 2.8

```html
<title>AH bonus week 50: alle Albert Heijn aanbiedingen deze week</title>

<h1>Albert Heijn bonus week 50 (7 t/m 13 december 2026)</h1>

<p>Albert Heijn heeft in week 50 (7 t/m 13 december 2026) 292 bonusaanbiedingen.
De grootste korting is 50% op alle producten van De Vegetarische Slager.
Bonusfinder haalt de aanbiedingen drie keer per dag op bij Albert Heijn.</p>

<p>Laatst bijgewerkt: <time datetime="{ISO-tijdstip}">{datum en tijd}</time>.
Bron: <a href="https://www.ah.nl/bonus">ah.nl/bonus</a>.</p>

<h2>De 12 scherpste Albert Heijn aanbiedingen van week 50</h2>
<h2>Alle 292 Albert Heijn aanbiedingen</h2>
```

## Fase 3: nieuwe paginatypes

Pas beginnen na akkoord van de eigenaar; deze taken vragen keuzes over data en indeling.

| # | ID | Taak | Afhankelijk van |
| --- | --- | --- | --- |
| 3.1 | G2 | Wekelijkse cijferpagina "Supermarktaanbiedingen week {n} in cijfers" met archief op een eigen URL per week | Opslag van weekcijfers |
| 3.2 | O1 | 30 tot 50 productsoortpagina's (bier, cola, koffiebonen, wasmiddel, luiers, kipfilet ...) op het categoriesjabloon | Indeling van aanbiedingen in productsoorten; keuze op zoekvolume door de eigenaar |
| 3.3 | O4 | Pagina's per actietype: /1-plus-1-gratis, /2e-halve-prijs, /50-procent-korting, ook per winkel | Actietype in de data (de MCP-server kan er al op zoeken) |
| 3.4 | G5 | Indexeerbare pagina over de MCP-server; footerlink daarheen in plaats van naar `/aanbiedingen#browse-about` | — |
| 3.5 | A4, A5 | Vaste FAQ-vragen per winkel; vergelijkingstabel per categorie (winkel, aantal acties, laagste prijs, hoogste korting) | — |
| 3.6 | G6 | Controle op uitschieters in eenheidsprijs voordat die getoond wordt (voorbeeld: € 1,89 met € 9,45 per liter) | — |
| 3.7 | T13 | Vaste set indexeerbare winkel-categoriecombinaties; onmogelijke combinaties (bijv. /gall-en-gall/huisdier) geven 404 | — |
| 3.8 | O6, O5 | Prijshistorie opslaan; daarna productpagina's en merkpagina's | Historie in de database |

Nieuwe paginatypes volgen dezelfde noindex-drempel als de winkel-categoriecombinaties: geen inhoud, geen index.

## Controlescript

Draai na elke fase tegen productie of een preview-deploy (`BASE` aanpassen).

```bash
BASE=https://bonusfinder.nu
for p in / /albert-heijn /groente /albert-heijn/groente; do
  html=$(curl -s "$BASE$p")
  echo "$p  kaarten(h3)=$(grep -o '<h3' <<<"$html" | wc -l)  euro=$(grep -o '€' <<<"$html" | wc -l)  img=$(grep -o '<img' <<<"$html" | wc -l)  time=$(grep -c '<time' <<<"$html")  vul-in=$(grep -c 'vul in' <<<"$html")"
done
curl -sI https://www.bonusfinder.nu/ | grep -iE '^(HTTP|location)'
curl -s "$BASE/robots.txt"
curl -s "$BASE/sitemap.xml" | grep -o '<lastmod>[^<]*' | sort -u | head
```

## Open vragen voor de eigenaar

- Naam, contactadres en eventueel KvK voor privacybeleid, footer en over-ons (E1, E2, E3).
- Klopt het dat er geen affiliate-links of betaalde plaatsingen zijn (E5)?
- Wordt prijshistorie al bewaard (O6)? Hebben aanbiedingen een merk en productsoort in de data (O1, O5)?
- Moet de Engelse versie vindbaar zijn? Dan zijn eigen URL's en hreflang nodig; nu wisselt de taal alleen in de browser.
- Is Search Console ingesteld (M1)? Zo nee: domeinproperty aanmaken en de sitemap indienen.
