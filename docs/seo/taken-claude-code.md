# Taken voor Claude Code

Elke taak is één GitHub Issue, één branch en één pull request. Taken met "Wacht op" kunnen pas af als Milan die handmatige taak (zie `taken-handmatig.md`) heeft gedaan; bouw dan alles wat kan en laat `TODO(Milan)` staan.

Lees eerst `CLAUDE.md` voor de vaste regels.

---

## Fase 1: Fundament (8 t/m 21 december 2026)

### F1-00 Aanbiedingen server-side renderen (voorwaarde uit de audit, punt 1)

De aanbiedingen laden nu via JavaScript uit `/api/offers`, en `/api/` staat dicht in robots.txt. Crawlers zien 0 aanbiedingen op de homepage en 24 van de 292 op /albert-heijn.

- Zorg dat de aanbiedingen in de eerste HTML-respons staan: op de homepage een selectie, op winkel- en categoriepagina's allemaal.
- Laat eerst je plan zien; dit raakt de opbouw van de site.

**Klaar als:** `curl -s https://<preview>/albert-heijn` bevat evenveel aanbiedingen als de pagina in de browser toont, en de homepage-HTML bevat er meer dan 0.

### F1-01 Over-ons-pagina

- Route bijvoorbeeld `/over-ons`. Inhoud: wie de site maakt, waarom, sinds wanneer, dat de site gratis is en waar de kosten van betaald worden.
- Wacht op: M1-01 (naam, foto, motivatie). Gebruik tot dan `TODO(Milan)`.

**Klaar als:** pagina live op de preview, gelinkt vanuit de footer, opgenomen in de sitemap, geen verzonnen persoonsgegevens.

### F1-02 Contact en perscontact

- Contactpagina of sectie met een e-mailadres voor pers en een zin als "Journalist? Ik lever graag cijfers op maat voor je artikel."
- Wacht op: M1-01 (pers-e-mailadres).

**Klaar als:** bereikbaar vanuit de footer; het e-mailadres staat er als tekst (niet alleen als formulier).

### F1-03 Methodepagina "Zo verzamelen we aanbiedingen"

- Beschrijf hoe de data echt tot stand komt. **Lees dat uit de code** (scrapers, cronjobs, bronnen, verversmoment). Verzin niets.
- Noem: de negen winkels, hoe vaak er ververst wordt, hoe acties worden geteld, wat de beperkingen zijn, hoe Gall & Gall wordt behandeld, en wanneer een aanbieding verloopt.

**Klaar als:** elke bewering op de pagina is terug te voeren op code of config; noteer in de PR per bewering het bestand waar het vandaan komt.

### F1-04 Privacybeleid aanvullen

- Vervang "[vul in: juridische naam / legal entity]" en controleer of de rest klopt met wat de site echt verzamelt (analytics, cookies, MCP-logs).
- Wacht op: M1-01 (juridische naam).

**Klaar als:** er staat geen placeholder meer in; de genoemde verwerkingen kloppen met de code.

### F1-05 Connectorpagina `/ai-assistent`

- Eigen pagina over de MCP-server. Inhoud: wat het is in één zin, de connector-URL (lees die uit de code), hoe je hem toevoegt in Claude en in ChatGPT, drie voorbeeldvragen, en een plek voor een schermafbeelding (`TODO(Milan)`, zie M1-06).
- Vervang links naar `/aanbiedingen#browse-about` door links naar deze pagina.
- Formulering: "gratis, zonder account". Niet "de enige".

**Klaar als:** pagina live, gelinkt vanuit homepage en footer, in de sitemap, met eigen title en description.

### F1-06 301 van www naar checkdebonus.nl

- Kijk of dit in de app of de hosting-config in de repo kan (middleware, `vercel.json`, `netlify.toml`, nginx-config, enz.).
- Kan dat niet: schrijf in de PR precies wat Milan bij DNS of hosting moet instellen (M1-03).

**Klaar als:** `curl -sI https://www.checkdebonus.nl/albert-heijn` geeft 301 met `Location: https://checkdebonus.nl/albert-heijn`, ook voor andere paden en met querystring.

### F1-07 Organization- en WebSite-schema

- JSON-LD op de homepage: `Organization` (of `Person` als maker) met naam "CheckDeBonus", url `https://checkdebonus.nl/`, logo, en een vaste `description` uit `docs/outreach/merkregels.md`.
- `sameAs`: de openbare GitHub-repo (F1-10). Directoryprofielen voegen we later toe.

**Klaar als:** het JSON-LD is geldig (controleer de syntax); Milan test het in de Rich Results Test.

### F1-08 Tool-annotaties op de MCP-server

- Zet op elke tool `readOnlyHint: true` en `destructiveHint: false`, plus een leesbare `title`. De Claude-directory eist dat elke tool `readOnlyHint` of `destructiveHint` heeft.
- Maak de toolbeschrijvingen concreet: wanneer gebruik je deze tool, wat komt eruit.

**Klaar als:** de server start, en een `tools/list` toont de annotaties op alle tools. Test met de MCP Inspector als die beschikbaar is.

### F1-09 Bronlink in elk MCP-antwoord

- Elk antwoord bevat de URL van de bijbehorende pagina op checkdebonus.nl (winkel, categorie of product).
- Voeg `utm_medium=mcp` en `utm_source=<client>` toe, waarbij `<client>` uit de `clientInfo.name` van de MCP-initialisatie komt (bijv. `claude-ai`, `chatgpt`). Onbekend: `utm_source=mcp`.

**Klaar als:** een testaanroep van elke tool geeft minstens één link naar `https://checkdebonus.nl/...` met de utm-parameters.

### F1-10 Openbare repo voor de MCP-server

- Is de site-repo privé, maak dan de inhoud voor een aparte openbare repo (bijv. `checkdebonus-mcp`) met alleen documentatie: README, `server.json`, voorbeelden. Geen broncode met geheimen.
- README: wat het is, connector-URL, hoe toevoegen in Claude en ChatGPT, tools met voorbeeldvragen, link naar `https://checkdebonus.nl/ai-assistent`.
- `server.json` volgens het actuele schema van het officiële MCP Registry (controleer de huidige documentatie van `modelcontextprotocol/registry` op GitHub). Naam in reverse-DNS-vorm op het eigen domein, bijv. `nl.checkdebonus/aanbiedingen`, met de remote-URL van de server.
- Wacht op: M1-04 (repo aanmaken), tenzij `gh` is ingelogd.

**Klaar als:** README en `server.json` staan klaar; `server.json` valideert tegen het schema.

### F1-11 Footer en interne links

- Footer met links naar over-ons, contact, methode en `/ai-assistent`.

**Klaar als:** de links staan op elke pagina en geven status 200.

---

## Fase 2: Distributie en verhaal (22 december 2026 t/m 24 januari 2027)

### F2-01 Publiceren in het MCP Registry

- Wacht op: M2-01 (Milan installeert `mcp-publisher`, logt in en zet het DNS-TXT-record).
- Publiceer daarna `server.json`.

**Klaar als:** `https://registry.modelcontextprotocol.io/v0/servers?search=checkdebonus` geeft 1 resultaat.

### F2-02 Glama-claimbestand

- Plaats `/.well-known/glama.json` volgens de actuele documentatie van Glama (controleer het formaat daar). Maintainer-e-mail: `TODO(Milan)`.

**Klaar als:** `curl https://checkdebonus.nl/.well-known/glama.json` geeft geldige JSON.

### F2-03 Uptime-check op de MCP-server

- Een geplande check (bijv. GitHub Action elk uur) die een MCP-`initialize` en `tools/list` doet en faalt als de server niet antwoordt. Glama toont de status publiek.

**Klaar als:** de workflow draait en faalt zichtbaar bij een kapotte URL (test met een foute URL).

### F2-04 Directoryteksten

Schrijf `docs/outreach/directories.md` met, in het Nederlands en het Engels:

- korte omschrijving (max. 160 tekens), lange omschrijving (max. 600 tekens)
- categorieën en tags
- drie voorbeeldvragen
- links: site, `/ai-assistent`, repo, privacybeleid

**Klaar als:** teksten volgen `merkregels.md` en bevatten geen claim "de enige".

### F2-05 Tweakers-forumtopic

Schrijf `docs/outreach/tweakers-topic.md`: een concept voor een topic over de bouw van CheckDeBonus en de MCP-server. Technisch, eerlijk over beperkingen, met de stack en hoe de data wordt verzameld (uit de methodepagina). Geen verkooppraat.

### F2-06 Mediapitches

Schrijf `docs/outreach/pitches.md` met een pitch per doel, elk max. 150 woorden:

- Tweakers-redactie (tip, na het forumtopic)
- ID.nl (app-selectie)
- Hart van Nederland, Kopen en besparen (haak: AI-assistent, niet "gratis vergelijker")
- RTL Nieuws / Editie NL (persoonlijk verhaal)
- regionale krant of omroep

Elke pitch: één concreet cijfer uit de data, de link `https://checkdebonus.nl/`, de vaste omschrijving, het pers-e-mailadres. Zet onder elke pitch een lijstje "te checken vóór verzenden".

### F2-07 Indieningsdossier Claude en ChatGPT

Schrijf `docs/outreach/indiening-claude-chatgpt.md` met alle gegevens die de portals vragen: naam, omschrijving, connector-URL, toolbeschrijvingen, privacybeleid-URL, testvragen met verwacht antwoord, contact. Controleer de actuele eisen in de documentatie van Claude (claude.com/docs/connectors) en OpenAI (developers.openai.com/plugins). Milan dient in (M2-03, M2-04).

---

## Fase 3: Data-PR en opvolging (25 januari t/m 8 maart 2027)

### F3-01 Wekelijkse cijferpagina (audit punt 8)

- Route bijv. `/cijfers` met per week een archief-URL (`/cijfers/2027-w05`).
- In zinnen, niet alleen tellers: aantal aanbiedingen totaal en per keten, aandeel bulkacties (1+1, 2+1, x voor y) per keten, grootste korting, top-categorieën. Gall & Gall apart.
- Week, datums en tijdstip van de laatste update zichtbaar.
- Onder de cijfers: "Gebruik je deze cijfers? Verwijs naar checkdebonus.nl."

**Klaar als:** de cijfers staan in de HTML en komen uit hetzelfde script als F3-05.

### F3-02 Maandelijkse aanbiedingenmonitor

- Route bijv. `/monitor/2027-01`. Eén kopcijfer per editie, toelichting in drie zinnen, tabel per keten, CSV-download.

**Klaar als:** de eerste editie staat op de preview en elk cijfer klopt met F3-05.

### F3-03 Blok "Data voor je artikel"

- Klein blok op winkel- en categoriepagina's: "Journalist? Ik lever cijfers op maat" met het pers-e-mailadres en een link naar `/cijfers`.

### F3-04 Meetscript MCP-gebruik

- Script dat uit de serverlogs telt: aanroepen per week, per tool en per client (`clientInfo.name`). Geen IP-adressen of andere persoonsgegevens opslaan.
- Uitvoer naar `docs/seo/metingen/mcp-gebruik.md`.

### F3-05 Cijfercontrole

- Script dat alle cijfers van de cijferpagina en de monitor opnieuw uitrekent uit de ruwe data en faalt bij een verschil. Draait vóór elke publicatie.

### F3-06 Pitch bij de monitor

- Schrijf per editie `docs/outreach/monitor-<maand>.md`: onderwerpregel, drie zinnen, het kopcijfer met bron, link naar de monitor. Voor de consumentenredacties van AD, NU.nl, De Telegraaf, de Volkskrant en de Consumentenbond.

### F3-07 (later) "Gebouwd met CheckDeBonus"

- Pas als anderen de MCP-server of data gebruiken: een pagina met die projecten.
