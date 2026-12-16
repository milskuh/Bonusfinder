# Taken voor Milan (handmatig)

Dit kan Claude Code niet voor je doen: het vraagt een account, DNS, je eigen naam of contact met mensen. Vink af wat klaar is; Claude Code leest deze lijst om te zien waar een taak op wacht.

## Fase 1: Fundament (8 t/m 21 december 2026)

- [ ] **M1-01 Gegevens aanleveren** voor F1-01 t/m F1-04: naam, foto, drie zinnen over waarom je Checkdebonus bouwde, juridische naam (of je eigen naam als je geen bedrijf hebt), en een pers-e-mailadres dat je echt leest.
- [ ] **M1-02 Search Console**: domein-property voor `checkdebonus.nl` aanmaken en verifiëren met een DNS-TXT-record.
- [ ] **M1-03 www-redirect**: alleen als F1-06 niet in de code kan. Stel de 301 in bij je DNS- of hostingprovider volgens de PR van F1-06.
- [ ] **M1-04 Openbare GitHub-repo** aanmaken voor de MCP-server (of `gh auth login` doen zodat Claude Code het kan).
- [ ] **M1-05 Pull requests nalopen en mergen.** Test het schema van F1-07 in de [Rich Results Test](https://search.google.com/test/rich-results).
- [ ] **M1-06 Schermafbeelding** van een antwoord in Claude met de Checkdebonus-connector, voor `/ai-assistent`.
- [ ] **M1-07 Nulmeting**: stel vijf vaste vragen in ChatGPT, Claude en Perplexity en noteer welke sites als bron verschijnen. Bijvoorbeeld: "waar is koffie deze week in de aanbieding", "beste site om supermarktaanbiedingen te vergelijken", "welke supermarkt heeft deze week de meeste 1+1 gratis". Zet een Google Alert op "checkdebonus.nl".

**Poort 1:** over-ons en methodepagina staan live.

## Fase 2: Distributie en verhaal (22 december 2026 t/m 24 januari 2027)

- [ ] **M2-01 MCP Registry**: installeer `mcp-publisher`, log in met de DNS-methode voor `checkdebonus.nl` en zet het TXT-record. Laat daarna Claude Code publiceren (F2-01).
- [ ] **M2-02 Directories**: claim de vermelding op Glama (na F2-02), LobeHub en mcp.directory. Vul de gratis formulieren in op mcpservers.org en mcp.so. Na Glama: pull request bij awesome-remote-mcp-servers. Smithery: eerst kijken of het nog bestaat. Gebruik de teksten uit F2-04 en noteer elke vermelding met URL en datum.
- [ ] **M2-03 Claude Connectors Directory**: indienen via claude.ai/directory/manage (betaald abonnement nodig), met het dossier uit F2-07.
- [ ] **M2-04 ChatGPT-directory**: identiteitsverificatie in het OpenAI-platform, daarna indienen als plugin met MCP-server.
- [ ] **M2-05 Claim toetsen**: voeg de PrijsProfeet-connector toe in Claude en vraag een hele boodschappenlijst door te rekenen. Kan die dat ook, dan valt "boodschappenlijst per winkel" af als onderscheid.
- [ ] **M2-06 Tweakers-topic** plaatsen (concept uit F2-05).
- [ ] **M2-07 Pitches versturen vanaf 5 januari** (concepten uit F2-06). Houd bij in `docs/outreach/log.md`: datum, wie, reactie.

**Poort 2:** 8 directoryvermeldingen en de eerste pitch verstuurd.

## Fase 3: Data-PR en opvolging (25 januari t/m 8 maart 2027)

- [ ] **M3-01 Monitor versturen** naar de consumentenredacties van AD, NU.nl, De Telegraaf, de Volkskrant en de Geldgids van de Consumentenbond (pitch uit F3-06).
- [ ] **M3-02 Bespaar-ecosysteem**: vraag bespaarbloggers (o.a. Gierige Gerda, Financieel Onafhankelijk Blog) om opname in bestaande artikelen. Praat mee op het Radar-forum als maker, open over je rol, zonder linkdump.
- [ ] **M3-03 Opvolgen** na 2 en na 4 weken op elk verzoek.
- [ ] **M3-04 Backlinks concurrenten**: haal met een gratis backlinkchecker de top-links op van supermarktscanner.nl, folderz.nl, reclamefolder.nl, prijsprofeet.nl, checkjebon.nl en boodschappenvergelijk.nl. Zet ze in `docs/seo/concurrenten-backlinks.md` en vraag Claude Code er nieuwe doelen uit te halen.
- [ ] **M3-05 Meting dag 90** (8 maart 2027): herhaal de vijf vragen uit M1-07 en vul de tabel "Meten" in `offpage-plan.md` in.
