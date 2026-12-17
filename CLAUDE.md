# Check de bonus – werkafspraken voor Claude Code

## Wat dit project is

Check de bonus vergelijkt de aanbiedingen van negen winkels: acht Nederlandse supermarkten (Albert Heijn, Jumbo, Lidl, Aldi, Dirk, PLUS, Hoogvliet, DekaMarkt) en Gall & Gall, een drankwinkel. Het is een hobbyproject van één maker (Milan). De site heeft ongeveer 145 landingspagina's (winkel, categorie, winkel plus categorie) en een gehoste MCP-server op `https://checkdebonus.nl/mcp`, zodat AI-assistenten (Claude, ChatGPT) de aanbiedingen kunnen opvragen.

Gecontroleerd in de code op 9 december 2026:

- Winkels: `STORE_PAGES` in `src/lib/seo.ts` en `SCRAPERS` in `src/scrapers/run.ts`. Vomar heeft een scraper maar staat uit (`DISABLED_BY_DEFAULT`) en heeft geen pagina; tel hem niet mee.
- Hoogvliet en Gall & Gall zijn best-effort (`BEST_EFFORT` in `run.ts`): hun scrape mag mislukken zonder dat de nachtrun faalt. Op 9 december 2026 had Hoogvliet geen actieve aanbiedingen, dus de site toonde die dag acht winkels. Controleer vóór je een aantal publiceert welke winkels echt aanbiedingen hebben: `https://checkdebonus.nl/api/supermarkets` geeft de winkels met minstens één actieve aanbieding.
- MCP-server: `src/app/mcp/route.ts` (endpoint), `src/lib/mcp/` (tools en queries), uitleg in `MCP.md`.

### Techniek in het kort

- Next.js 15 (App Router), React 19, Tailwind 4, Prisma op Supabase Postgres, Clerk voor inloggen, Upstash voor rate limiting. Hosting op Vercel. `vercel.json` zet alleen de functieregio op `dub1` (Dublin), naast de database in `eu-west-1`; redirects en headers staan in `next.config.ts`.
- Scrapers in `src/scrapers/`, drie keer per dag via `.github/workflows/daily-scrape.yml`.
- Een push naar `master` zet productie automatisch live. Werk altijd in een branch.

## SEO en off-page

We werken een off-page linkbuildplan af. Lees deze bestanden voordat je aan een SEO-taak begint:

- `docs/seo/offpage-plan.md`: het plan, de sporen en de doellijst
- `docs/seo/onpage-audit.md`: de on-page audit (7 december 2026)
- `docs/seo/taken-claude-code.md`: jouw taken, met eisen per taak
- `docs/seo/taken-handmatig.md`: wat Milan zelf doet; raak die taken niet aan, maar zeg het als een taak van jou op één ervan wacht
- `docs/outreach/merkregels.md`: vaste omschrijvingen en wat we wel en niet claimen

### Vaste regels

1. **Naam:** schrijf het merk zoals je het uitspreekt, drie woorden: "Check de bonus" als het alleen staat, een zin begint of na de streep in een paginatitel staat ("… | Check de bonus"), anders "check de bonus". Dat geldt ook voor metabeschrijvingen, schema en teksten voor buiten (pitches, directories). In code komt het uit `APP_NAME` / `APP_NAME_IN_TEXT` (`src/lib/config.ts`). Alleen het domein is één woord: checkdebonus.nl. De site heette tot december 2026 Bonusfinder (bonusfinder.nu); die oude naam en dat domein gebruik je nergens meer, behalve in redirects en oude bestanden die bewust blijven staan. Uitzondering in de Bespaargids: in koppen van artikelen schrijf je "CheckDeBonus"; links volgen dezelfde regels (zie `content/bespaargids/README.md`).
2. **Linkdoel:** gebruik altijd `https://checkdebonus.nl/` (zonder www, met https, met slash). Alleen de connectorpagina en de cijferpagina mogen een tweede linkdoel zijn.
3. **Geen claim "de enige".** PrijsProfeet en Schappy hebben ook een MCP-server met Nederlandse supermarktaanbiedingen. Schrijf "gratis, zonder account".
4. **Cijfers:** elk gepubliceerd cijfer moet herleidbaar zijn tot een week en een telling in de data. Houd Gall & Gall apart wanneer je supermarkten vergelijkt. Verzin nooit cijfers, citaten of feiten over de werking van de site; lees ze uit de code of de data.
5. **Persoonlijke gegevens:** naam, foto, juridische naam en e-mailadres van Milan staan als `TODO(Milan)` in de tekst tot hij ze aanlevert. Vul ze nooit zelf in.
6. **Geen geheimen in de repo:** API-keys, tokens en wachtwoorden horen in de hosting-omgeving, nooit in code, docs of commits.

### Zo werk je een taak af

1. Lees de taak in `docs/seo/taken-claude-code.md` (of het GitHub Issue) en de bestanden hierboven.
2. Bekijk eerst hoe de site is opgebouwd (framework, routes, hosting-config) voordat je iets voorstelt.
3. Laat bij grotere taken eerst je plan zien en wacht op akkoord.
4. Werk in een eigen branch: `seo/<taak-id>-<korte-naam>`, bijvoorbeeld `seo/F1-03-methodepagina`.
5. Controleer vóór de pull request de eisen onder "Klaar als" van de taak. Doe dat met echte checks (bijv. `curl` op de gebouwde of lokale pagina), niet op het oog.
6. Open een pull request met: wat er veranderd is, hoe je het getest hebt, en welke `TODO(Milan)` er nog open staan.
7. Merge nooit zelf. Milan bekijkt de preview en merget.
