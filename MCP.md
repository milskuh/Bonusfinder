# Bonusfinder MCP-server

Remote MCP-server waarmee AI-assistenten (Claude, en elke andere MCP-client) de
supermarktaanbiedingen van bonusfinder.nu kunnen doorzoeken en vergelijken.

- **Endpoint:** `https://bonusfinder.nu/mcp`
- **Transport:** Streamable HTTP, stateless, JSON-responses (geen SSE, geen sessies)
- **Auth:** geen. Alle tools zijn read-only en tonen dezelfde publieke data als de site.
- **Winkels:** Albert Heijn, Jumbo, Lidl, Aldi, Dirk, Hoogvliet, DekaMarkt, Gall & Gall, PLUS

## Tools

| Tool | Wat | Parameters |
|---|---|---|
| `zoek_aanbiedingen` | Aanbiedingen zoeken en filteren | `query?`, `supermarkt?`, `categorie?`, `actie?` (`1+1 gratis`, `2+1 gratis`, `2e halve prijs`, `x voor y`, `% korting`), `alleen_met_prijs?`, `sorteer?` (`korting`, `prijs`, `prijs_per_eenheid`), `week` (`deze`/`volgende`), `limiet` (1–50) |
| `vergelijk_product` | Eén product per supermarkt, gesorteerd op prijs per eenheid | `product` (2–100 tekens), `categorie?`, `week` |
| `goedkoopste_winkel_voor_lijst` | Totaalprijs per supermarkt voor een boodschappenlijst, plus de goedkoopste combinatie | `items: [{product, aantal?, categorie?}]` (1–20), `week` |

Elke tool heeft een `title`, `readOnlyHint: true`, `destructiveHint: false`,
`idempotentHint: true` en `openWorldHint: false`. Beschrijvingen staan in NL en EN.
Elk resultaat heeft een `link` naar bonusfinder.nu. Een filter op één winkel of één
categorie linkt naar de landingspagina (`/aanbiedingen/albert-heijn`,
`/aanbiedingen/categorie/frisdrank`), anders naar de gefilterde feed.

`supermarkt` accepteert ook gewone namen ("Albert Heijn", "Gall & Gall", "Deka"):
die worden naar de slug omgezet voordat ze gevalideerd worden.

**Prijzen.** Elk resultaat heeft `prijs`, `normale_prijs` en `korting_procent` waar de
winkel die publiceert, en altijd een `prijs_toelichting`: één zin die de assistent
letterlijk kan gebruiken. AH en Jumbo publiceren voor veel acties ("1+1 gratis",
"25% korting" op een hele reeks) geen vaste actieprijs; dan zegt de toelichting dat,
in plaats van een bedrag te verzinnen.

**Categorie per item.** Geef bij een lijst per item een `categorie` mee
(`{"product": "melk", "categorie": "zuivel"}`). Zonder categorie kan "melk" bij
melkchocolade uitkomen als er geen echte melk in de aanbieding is.

## Hoe het werkt

Het is een route in de bestaande Next.js-app, dus het draait op dezelfde database,
dezelfde deploy en hetzelfde domein als de site.

| Bestand | Rol |
|---|---|
| `src/app/mcp/route.ts` | HTTP-endpoint: rate limit, body-check, limiet op gelijktijdige verzoeken, per POST een server + transport (stateless), CORS, 405 voor GET/DELETE |
| `src/lib/mcp/guard.ts` | Pure request-guards: body-limiet, Content-Type, rate-limit-sleutel en -bucket, in-flight-slots |
| `src/lib/mcp/server.ts` | Tool-definities: namen, titels, NL/EN-beschrijvingen, Zod-schema's, annotaties |
| `src/lib/mcp/queries.ts` | Databasequeries per tool, met statement timeout en eigen cache |
| `src/lib/mcp/format.ts` | Pure helpers: winkel-aliassen, categorieën, actiepatronen, links, prijstoelichting, tekst opschonen |
| `src/lib/mcp/*.test.ts` | Unit tests |

Hergebruikt uit de site:

- `timeframeWhere` (`src/lib/queries/timeframe.ts`) voor "deze week" en "volgende week"
- `toPrefixTsQuery` en `likeEscape` (`src/lib/queries/search.ts`) en de `searchVector`-kolom voor zoeken
- `optimizeBasket` (`src/lib/queries/basket.ts`), de pure optimiser achter het mandje, voor de boodschappenlijst
- `createCache` (`src/lib/cache.ts`): de MCP heeft een eigen cache van 100 items, los van die van de site

**Productmatching.** `vergelijk_product` en `goedkoopste_winkel_voor_lijst` zoeken eerst
op hele woorden (`plainto_tsquery('dutch', …)`), zodat "melk" wel "Halfvolle melk"
vindt maar geen "Melkchocolade". Vinden ze niets, dan vallen ze terug op de bredere
zoekfunctie van de site (prefix plus substring), maar alleen voor termen van minstens
3 tekens. Het veld `match` (`exact` of `breed`) laat zien welke gebruikt is.

**Links.** Links krijgen `utm_source=mcp&utm_medium=assistant`, zodat GA4 dit verkeer
apart laat zien.

## Beveiliging en limieten

De server geeft alleen aanbiedingen, producten en winkelnamen terug: dezelfde publieke
data als de site. Gebruikers, favorieten en mandjes zijn vanuit de MCP-code niet
bereikbaar. Alle invoer gaat als parameter naar SQL (geen string-concatenatie).

Een verzoek doorloopt, in deze volgorde:

| Laag | Limiet | Antwoord als het overschreden wordt |
|---|---|---|
| Rate limit per IP (IPv6 per /64-blok) | 60 per minuut | 429 met `Retry-After` |
| Rate limit voor Anthropic's uitgaande IP-range (`160.79.104.0/21`), gedeeld door alle Claude-gebruikers | 600 per minuut | 429 |
| Content-Type | `application/json` | 415 |
| Body | 32 KB, gestopt met lezen zodra het erover gaat | 413 |
| JSON-RPC | één bericht per verzoek, geen batches | 400 |
| Gelijktijdige verzoeken per instance | 4 | 503 met `Retry-After: 2` |
| Elke zoekquery | 3 seconden `statement_timeout` (`SET LOCAL`, alleen binnen die transactie) | generieke foutmelding van de tool |
| Invoer | query max 100 tekens, lijst max 20 items, `limiet` max 50 | validatiefout |

Extra IP-ranges voor de gedeelde bucket kun je toevoegen met de env var
`MCP_SHARED_IP_RANGES` (komma-gescheiden CIDR's). Productnamen, merken en actieteksten
komen van winkelsites; voordat ze naar de assistent gaan worden onzichtbare tekens
verwijderd en wordt de lengte op 200 tekens begrensd.

**Belangrijk: de rate limit is nu per instance.** Zonder Upstash telt elke Vercel-instance
apart. Voor een echte globale limiet:

1. Maak een (gratis) Upstash Redis-database en zet `UPSTASH_REDIS_REST_URL` en
   `UPSTASH_REDIS_REST_TOKEN` in Vercel. `src/lib/rate-limit.ts` gebruikt ze dan automatisch.
2. Of zet in Vercel → Firewall een rate-limit-regel op pad `/mcp`, bijvoorbeeld 120
   verzoeken per minuut per IP. Die werkt vóór de functie draait, dus kost geen invocations.

**Controleer `DATABASE_URL` in Vercel.** Gebruik de Supabase-pooler in transaction mode:
poort `6543` met `?pgbouncer=true&connection_limit=1`. Op poort `5432` (session mode)
houdt elke instance een eigen databaseverbinding vast, en dan kan veel MCP-verkeer de
verbindingen van de site opmaken.

**Functies draaien in Dublin (`dub1`).** `vercel.json` zet de regio vast naast de database
(Supabase `eu-west-1`, Ierland). Zonder die instelling draaien ze in `iad1` (Washington) en
gaat elke query over de Atlantische Oceaan.

## SEO-pagina's

Naast de MCP heeft de site indexeerbare pagina's per winkel en per categorie. De MCP
linkt ernaar, en ze staan in de sitemap en in `/llms.txt`.

| URL | Inhoud |
|---|---|
| `/aanbiedingen` | Overzicht met links naar alle winkels en categorieën |
| `/aanbiedingen/<winkel>` | `albert-heijn`, `jumbo`, `lidl`, `aldi`, `dirk`, `plus`, `hoogvliet`, `dekamarkt`, `gall-en-gall` |
| `/aanbiedingen/categorie/<categorie>` | 22 categorieën, bijv. `frisdrank`, `bier-wijn`, `vlees`, `zuivel` |
| `/llms.txt` | Tekstoverzicht van de site en het MCP-endpoint, voor AI-crawlers |

Elke pagina heeft één H1, H2's per sectie, een FAQ uit de echte data, JSON-LD
(BreadcrumbList, CollectionPage met Product/Offer, FAQPage) en een canonical URL.
Een pagina zonder actuele aanbiedingen krijgt `noindex, follow`. Ze worden bij het
eerste bezoek gerenderd en daarna elk half uur ververst (ISR).

## Lokaal testen

Je hebt een `.env` met `DATABASE_URL` nodig (zie `.env.example`).

```powershell
npm install
```

```powershell
npm run dev
```

Het endpoint draait dan op `http://localhost:3000/mcp`.

### MCP Inspector (UI)

```powershell
npx @modelcontextprotocol/inspector
```

1. Open de URL die de Inspector print (met het `MCP_PROXY_AUTH_TOKEN` erin).
2. Kies **Transport Type: Streamable HTTP** en vul in: `http://localhost:3000/mcp`.
3. Klik **Connect**, ga naar **Tools** → **List Tools**, kies een tool, vul de velden in en klik **Run Tool**.

Controleer in de Inspector dat elke tool een titel en `readOnlyHint: true` heeft, en
dat elk resultaat links naar bonusfinder.nu bevat.

### MCP Inspector (CLI)

```powershell
npx @modelcontextprotocol/inspector --cli http://localhost:3000/mcp --transport http --method tools/list
```

```powershell
npx @modelcontextprotocol/inspector --cli http://localhost:3000/mcp --transport http --method tools/call --tool-name zoek_aanbiedingen --tool-arg query=bier --tool-arg supermarkt=ah
```

```powershell
npx @modelcontextprotocol/inspector --cli http://localhost:3000/mcp --transport http --method tools/call --tool-name goedkoopste_winkel_voor_lijst --tool-arg 'items=[{"product":"kipfilet","categorie":"vlees"},{"product":"melk","aantal":2,"categorie":"zuivel"}]'
```

### Zonder Inspector (curl)

Stateless, dus je kunt direct `tools/list` aanroepen zonder `initialize`:

```powershell
curl.exe -s -X POST http://localhost:3000/mcp -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" -d '{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/list\"}'
```

### Unit tests

```powershell
npm test
```

## Deployen

De server gaat mee met de deploy van de site op Vercel. Er zijn geen nieuwe verplichte
environment variables: hij gebruikt dezelfde `DATABASE_URL`.

De MCP en de SEO-pagina's staan op branch `feat/mcp-seo` (gemaakt vanaf `master`). Die
branch bevat bewust **niet** jouw lokale, niet-gecommitte wijzigingen aan
`middleware.ts` en `layout.tsx`.

1. Controleer: `npm run typecheck`, `npm test` en `npm run build`.
2. Preview-deploy en controleer die:

   ```powershell
   npx.cmd vercel
   ```

3. Productie:

   ```powershell
   npx.cmd vercel --prod
   ```

4. Controleer productie:

   ```powershell
   npx @modelcontextprotocol/inspector --cli https://bonusfinder.nu/mcp --transport http --method tools/list
   ```

   Een `GET https://bonusfinder.nu/mcp` geeft bewust **405** (stateless server zonder SSE-stream).

5. **Merge `feat/mcp-seo` in `master`.** Een latere deploy vanaf `master` haalt de MCP
   en de SEO-pagina's anders weer weg.

6. Test in Claude: **Settings → Connectors → Add custom connector**, URL `https://bonusfinder.nu/mcp`,
   en stel een vraag als "Waar is pindakaas deze week het goedkoopst?".

## Connectors Directory: checklist

Klaar in de code:

- [x] Streamable HTTP op een publieke HTTPS-URL
- [x] Elke tool heeft `title` en `readOnlyHint: true` (plus `destructiveHint: false`)
- [x] Tool- en parameterbeschrijvingen in NL en EN, met zoektermen als aanbieding, bonus, 1+1 gratis, folder en goedkoopste
- [x] Elk resultaat linkt naar bonusfinder.nu
- [x] Servernaam, titel, `websiteUrl`, iconen en `instructions` in de initialize-response
- [x] Duidelijke foutmeldingen (Zod-validatie noemt de geldige waarden; DB-fouten geven `isError` met NL/EN-tekst)
- [x] Rate limiting en begrensde queries

Nog zelf te regelen voor het indienen:

- [ ] Privacyverklaring die de MCP-server noemt (vermeld dat de server geen persoonsgegevens opslaat en geen login gebruikt)
- [ ] Een supportcontact (e-mailadres)
- [ ] Een paar voorbeeldvragen, bijvoorbeeld:
  - "Wat zit er deze week in de bonus bij Albert Heijn?"
  - "Waar is koffie deze week 1+1 gratis?"
  - "Bij welke supermarkt doe ik het goedkoopst boodschappen voor melk, eieren, kipfilet en pindakaas?"
- [ ] Het indienformulier voor de Connectors Directory

## Bekende beperkingen

- **Alleen actieprijzen.** Bonusfinder kent geen normale winkelprijzen. Het lijsttotaal telt dus alleen items die in de aanbieding zijn; `items_gevonden` laat per winkel zien hoeveel dat er zijn.
- **Geen vaste prijs bij veel AH/Jumbo-acties.** Zie "Prijzen" hierboven.
- **Categorisering.** Sommige chocoladeproducten met "melk" in de naam staan in de categorie zuivel. Dat is een fout in `categorize.ts`, niet in de MCP.
- **Prijs per eenheid ontbreekt vaak.** Niet elke winkel publiceert een inhoud. Zulke aanbiedingen komen in `vergelijk_product` achteraan, gesorteerd op schapprijs.
- **Cache en rate limit per instance.** Zie "Beveiliging en limieten".

## Versie

`MCP_SERVER_VERSION` in `src/lib/mcp/server.ts`. Verhoog deze als je tools of hun output verandert.
