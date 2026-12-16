# Off-page linkbuildplan Checkdebonus

Stand: 8 december 2026. Volledige versie met alle bronnen: het Claude-doc "Bonus Finder: off-page linkbuildplan".

## Kern

Checkdebonus heeft sterke data (circa 1.727 aanbiedingen bij 9 winkels op 145 landingspagina's) maar niets waar een journalist, directory of blogger naar kan linken: geen over-ons, geen methodepagina, geen eigen pagina voor de MCP-server en geen vermelding in het officiële MCP Registry. Het plan lost dat eerst op en bouwt daarna autoriteit in vier sporen.

- Concurrenten verdienen links met **data** (Supermarktscanner levert prijsdata aan AD, Telegraaf, NU.nl, BNR, Volkskrant; Folderz biedt journalisten gratis data aan) en met het **verhaal van de maker** (Boodschappenvergelijk bij Hart van Nederland, Checkjebon bij RTL Nieuws en ID.nl).
- De MCP-server is **niet uniek** (PrijsProfeet, Schappy). Wat wel onderscheidt: gratis, zonder account, en een boodschappenlijst doorrekenen per winkel. Die laatste claim is nog niet getoetst tegen PrijsProfeet.
- De MCP-server verhoogt Google-rankings **niet rechtstreeks**. Hij levert vermeldingen in directories, een nieuwshaak en gebruik binnen Claude en ChatGPT op.
- Alle linkverzoeken gaan naar de **homepage** met het anker **"Checkdebonus"**.

## Wat nu ontbreekt

| Wat ontbreekt | Oplossing | Taak |
| --- | --- | --- |
| Over-ons, contact, methodepagina | Pagina's met maker, pers-e-mail en uitleg over de data | F1-01 t/m F1-04 |
| Eigen pagina voor de MCP-server | `/ai-assistent` met uitleg, voorbeeldvragen en connector-URL | F1-05 |
| Eén vast linkdoel | 301 van www naar `https://checkdebonus.nl/` | F1-06 |
| Vermelding in het MCP Registry | Publiceren met `server.json` en domeinverificatie | F1-10, F2-01 |
| Search Console | Domein-property | M1-02 |
| Citeerbare cijfers | Wekelijkse cijferpagina | F3-01 |

Twee punten uit de on-page audit zijn een voorwaarde: server-side rendering van de aanbiedingen (F1-00) en de vertrouwenspagina's.

## De vijf sporen, in volgorde

1. **Fundament.** Over-ons, perscontact, methodepagina, connectorpagina, 301 van www, Search Console, Organization-schema.
2. **MCP-distributie.** MCP Registry, Glama en andere directories, Claude Connectors Directory, ChatGPT-directory.
3. **Makersverhaal.** Eén verhaal voor techmedia en consumentenrubrieken: waarom je dit bouwde, wat het een huishouden bespaart, en dat het ook in een AI-assistent werkt.
4. **Data-PR.** Maandelijkse aanbiedingenmonitor met één opvallend cijfer per editie en een blok "Data voor je artikel".
5. **Bespaar-ecosysteem.** Bespaarbloggers, budgetcoaches, forums.

### Haken voor data-PR

- De Consumentenbond meldde in 2026 dat meer dan de helft van de supermarktaanbiedingen een bulkaanbieding is. Checkdebonus kan dat aandeel elke week per keten laten zien.
- De ACM verwacht eind 2026 een onderzoek naar boodschappenprijzen te publiceren.
- Questionmark en de NOS: het grootste deel van de aanbiedingen is ongezond. Op Checkdebonus is alcohol de grootste categorie; reken Gall & Gall apart.
- Seizoensmomenten: kerstdiner, prijs van één product (koffie, margarine).

## Doellijst

| Doel | Spoor | Actie |
| --- | --- | --- |
| Officieel MCP Registry | MCP | Publiceren met `mcp-publisher` en `server.json`; naamruimte verifiëren via DNS |
| Glama | MCP | Vermelding claimen met `/.well-known/glama.json`; health check groen houden |
| LobeHub, mcp.directory | MCP | Claimen wat automatisch is overgenomen |
| GitHub awesome-remote-mcp-servers | MCP | Pull request, na de Glama-vermelding |
| mcpservers.org, mcp.so | MCP | Gratis formulier |
| Smithery | MCP | Eerst status checken (mogelijk gestopt per 31 oktober 2026) |
| Claude Connectors Directory | MCP | Indienen via claude.ai/directory/manage |
| ChatGPT-directory | MCP | Indienen als plugin met MCP-server; identiteitsverificatie vereist |
| Tweakers | Makersverhaal | Forumtopic over de bouw en de MCP-server, daarna tip aan de redactie |
| ID.nl | Makersverhaal | Tip voor de maandelijkse app-selectie |
| Hart van Nederland | Makersverhaal | Pitch met de AI-assistent als haak (schreef 16 november al over Boodschappenvergelijk) |
| RTL Nieuws, Editie NL | Makersverhaal | Pitch met het persoonlijke verhaal |
| Regionale krant of omroep | Makersverhaal | Kort bericht over de maker |
| AD, NU.nl, Telegraaf, Volkskrant | Data-PR | Eén cijfer uit de monitor per maand |
| Consumentenbond Geldgids | Data-PR | Opname bij een update over prijsvergelijkers |
| Radar-forum | Bespaar-ecosysteem | Meepraten als maker, open over je rol |
| Bespaarbloggers (o.a. Gierige Gerda, Financieel Onafhankelijk Blog) | Bespaar-ecosysteem | Opname als hulpmiddel in bestaande artikelen |
| Welingelichte Kringen | Bespaar-ecosysteem | Tip na de eerste publicatie elders |

## Planning

| Fase | Periode | Poort om naar de volgende fase te gaan |
| --- | --- | --- |
| 1 Fundament | 8 t/m 21 december 2026 | Over-ons en methodepagina staan live |
| 2 Distributie en verhaal | 22 december 2026 t/m 24 januari 2027 | 8 directoryvermeldingen, eerste pitch verstuurd |
| 3 Data-PR en opvolging | 25 januari t/m 8 maart 2027 | Meting op dag 90 |

Mediapitches pas vanaf 5 januari. Elk verzoek krijgt een opvolging na 2 en na 4 weken.

## Wat we niet doen

- Geen claim "de enige met een MCP-server".
- Geen gekochte links, linkruil of startpagina's.
- Geen zoekwoord-ankers zoals "supermarkt aanbiedingen".
- Geen betaalde directoryvermeldingen in de eerste 90 dagen.
- Geen outreach vóór het fundament staat.

## Meten

| Wat | Nu | Voorstel dag 90 | Hoe |
| --- | --- | --- | --- |
| Vermeldingen in MCP-directories | 0 in het officiële register | 8 | Lijst met URL en datum |
| Verwijzende domeinen | Onbekend | 10 buiten de MCP-directories | Search Console, rapport Links |
| Vermeldingen in media | 0 gevonden | 2 | Zoeken op "checkdebonus.nl", Google Alert |
| Gebruik MCP-server | Onbekend | Vastleggen, maandelijks vergelijken | Serverlogs: aanroepen per week, unieke clients |
| Zichtbaarheid in AI-antwoorden | Onbekend | Genoemd in minstens 1 van 3 assistenten | Vijf vaste vragen in ChatGPT, Claude, Perplexity |

## Niet geverifieerd

Backlinkprofielen en posities in Google.nl van concurrenten zijn niet gemeten. Of de MCP-server van PrijsProfeet ook een boodschappenlijst doorrekent, is niet getest.
