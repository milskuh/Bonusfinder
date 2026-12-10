# Bonusfinder: SEO-, AEO- en GEO-audit (uitgebreid rapport)

7 december 2026

## Samenvatting

Bonusfinder heeft een nette technische basis, maar Google en AI-assistenten krijgen het grootste deel van de aanbiedingen niet te zien. De HTML van de homepage bevat nul aanbiedingen en nul prijzen. Winkel- en categoriepagina's bevatten er 24, ook als er 292 zijn (Albert Heijn) of 343 (alcohol). De rest laadt via `/api/offers`, en `/api/` staat in robots.txt op Disallow.

| Onderdeel | Oordeel | Kern |
| --- | --- | --- |
| Techniek en crawlbaarheid | Matig | Basis is goed; de aanbiedingen zelf zijn grotendeels onzichtbaar voor crawlers |
| On-page en paginatypes | Matig | 145 goede landingspagina's; geen pagina's voor product, merk, actietype of volgende week |
| AEO (direct antwoord) | Matig | FAQ met live data staat er; antwoorden zijn te kaal en bovenaan staat geen antwoord |
| GEO (geciteerd worden door AI) | Matig | Unieke data, MCP-server en llms.txt; de cijfers staan niet in citeerbare zinnen |
| E-E-A-T (vertrouwen) | Zwak | Geen over-ons, geen contact, privacybeleid met lege invulvelden |

### De drie grootste problemen

1. **Aanbiedingen staan niet in de HTML.** Een crawler die de homepage ophaalt ziet 293 woorden, allemaal navigatie. Dat is de reden om met techniek te beginnen: wat niet wordt opgehaald, kan niet ranken en niet geciteerd worden.
2. **De pagina's waar de meeste zoekvragen op binnenkomen bestaan niet.** Er is geen URL voor "bier aanbieding", "1+1 gratis", een merk, een los product of "AH bonus volgende week". Folderz en Supermarktscanner hebben die wel.
3. **Niemand kan zien wie Bonusfinder is.** Het privacybeleid toont letterlijk "[vul in: juridische naam / legal entity]". Er is geen over-ons-pagina, geen contactadres en geen uitleg van de methode.

### Eerst doen

1. Render de aanbiedingen server-side op de homepage en volledig op de landingspagina's (T1, T2).
2. Vul het privacybeleid in en zet een over-ons- en methodepagina live (E1 tot E3).
3. Zet een antwoordblok van twee tot drie zinnen onder elke H1 en herschrijf de FAQ-antwoorden (A1, A2).
4. Maak "volgende week" een eigen URL per winkel (O2).
5. Begin met 30 tot 50 productsoortpagina's, zoals bier, cola en wasmiddel (O1).

De ID's verwijzen naar de bevindingen in de secties hieronder. Het volledige actieplan per fase staat in de sectie Actieplan.

## Aanpak en reikwijdte

De audit vergelijkt per pagina wat de server terugstuurt met wat een bezoeker na het laden ziet. Dat verschil bepaalt wat een crawler of AI-model kan lezen. Gemeten op 7 december 2026 in een gewone browser, zonder inlog.

**Gecontroleerd:** de homepage, /aanbiedingen, /albert-heijn, /jumbo, /lidl, /gall-en-gall, /groente, /koffie, /alcohol, /albert-heijn/groente, /jumbo/vis, /privacy, drie niet-bestaande URL's, parameter-URL's (`?timeframe`, `?q`, `?sort`), robots.txt, sitemap.xml (146 URL's), llms.txt en het MCP-endpoint.

### Hoe de BlueGen-logica is vertaald

BlueGen is een B2B-site met artikelen; Bonusfinder is een site die pagina's uit data genereert. De regels gelden hier daarom voor sjablonen, niet voor losse artikelen. Eén aanpassing in het winkelsjabloon werkt door op alle winkelpagina's tegelijk.

| Bron | Regel | Toepassing op Bonusfinder |
| --- | --- | --- |
| Blog-playbook | Voeg toe aan bestaande SEO-waarde, haal niets weg | Het domein heeft nog geen posities te beschermen. Leg de URL-structuur nu vast; daarna geldt deze regel |
| Blog-playbook | Antwoord eerst, onder de H1 en onder elke H2 | Antwoordblok met live cijfers onder elke H1 |
| Blog-playbook | Interne links met beschrijvende ankertekst naar de pagina's die moeten scoren | Staat al goed; uitbreiden naar nieuwe paginatypes |
| AI Mode-snippetregels | Elke alinea opent met een complete zin van maximaal 160 tekens die het onderwerp noemt | FAQ-antwoorden en intro's herschrijven |
| AI Mode-snippetregels | Elke sectie levert een eigen snippet; bewijs staat als tekst in de HTML | Koppen per sectie specifiek maken; aanbiedingen in de HTML zetten |
| GEO-paper | Statistieken, citaten en bronvermelding verhogen het aandeel in een AI-antwoord | Eigen cijfers als zinnen uitschrijven; methode en bron tonen |
| GEO-paper | Een pagina moet eerst opgehaald worden; daarna telt de tekst | Techniek gaat voor |
| E-E-A-T-standaard | Zichtbare maker, datums, traceerbare cijfers, geen tegenstrijdigheden | Over-ons, tijdstempel per pagina, methodepagina |

### Niet gemeten

- Search Console en Analytics: geen toegang. Of en hoe Google de pagina's nu indexeert is niet vastgesteld.
- Zoekvolumes: de keuze van nieuwe paginatypes is gebaseerd op wat concurrenten hebben, niet op volumes.
- Snelheid: één meting in één browser, geen veldgegevens.
- Backlinks en andere off-page factoren vallen buiten deze audit. Voor een nieuw domein zijn ze wel de grootste rem op posities.
- supermarktaanbiedingen.com gaf tijdens de audit een foutmelding en is niet vergeleken.

## Wat al goed staat

De landingspagina's zijn beter opgezet dan bij de meeste nieuwe sites. Deze punten moeten bij elke wijziging intact blijven.

- **Unieke title, description, H1 en canonical per pagina.** De description bevat live cijfers: "AH bonus deze week: alle 292 acties met prijzen, kortingen en 1+1 gratis op een rij. Geldig t/m 13 december."
- **Dunne pagina's worden uitgesloten.** 86 van de 198 winkel-categoriecombinaties staan niet in de sitemap. De vier die zijn nagekeken hebben `noindex, follow`, bijvoorbeeld /jumbo/vis.
- **Structured data op landingspagina's.** BreadcrumbList, CollectionPage met een ItemList van producten (naam, afbeelding, prijs, geldigheid, verkoper) en FAQPage. Op de homepage WebSite en Organization.
- **FAQ uit live data.** De vragen staan zichtbaar op de pagina en komen overeen met de schema.
- **Parameter-URL's zijn afgevangen.** `?q=`, `?sort=` en `?timeframe=` wijzen met een canonical naar de schone URL.
- **Foutafhandeling.** Niet-bestaande URL's geven status 404 met noindex. Een afsluitende slash wordt omgeleid. HSTS staat aan.
- **Interne links.** Elke pagina linkt naar alle 9 winkels en 22 categorieën, met ankerteksten als "Jumbo aanbiedingen". Winkelpagina's linken door naar hun categorieën en naar de andere winkels.
- **Afbeeldingen.** Productfoto's hebben de productnaam als alt-tekst; decoratieve logo's hebben een lege alt.
- **AI-toegang.** robots.txt laat alle crawlers toe, er is een llms.txt en een MCP-server met drie tools (zoeken, product vergelijken, goedkoopste winkel voor een boodschappenlijst).
- **Gebruikservaring.** Op een telefoon van 375 px breed staat de eerste aanbieding in het eerste scherm. Elke kaart toont korting, prijs, oude prijs, eenheidsprijs en einddatum.

## Techniek en indexeerbaarheid

Het grootste technische probleem is dat de aanbiedingen na het laden via JavaScript worden opgehaald. De server stuurt hooguit de eerste 24 mee. De rest komt uit `/api/offers?page=2` en verder, zodra de bezoeker scrolt.

| Pagina | Actieve aanbiedingen | In de HTML van de server |
| --- | --- | --- |
| Homepage | 1.727 | 0 |
| /albert-heijn | 292 | 24 |
| /alcohol | 343 | 24 |
| /gall-en-gall | 259 | 24 |
| /jumbo | 140 | 24 |
| /lidl | 42 | 24 |

Op de homepage is de sectie "Resultaten" in de HTML leeg: geen productnaam, geen euroteken. De carrousel "Top deals deze week" is op elke pagina leeg in de HTML. Google kan JavaScript uitvoeren, maar haalt daarbij geen bronnen op die robots.txt blokkeert, en `/api/` is geblokkeerd. De meeste AI-crawlers voeren geen JavaScript uit.

| ID | Bevinding | Verbeterpunt | Prioriteit |
| --- | --- | --- | --- |
| T1 | Homepage bevat 0 aanbiedingen in de HTML | Render "Top deals" en de eerste 24 tot 48 resultaten server-side, zoals de landingspagina's al doen | Hoog |
| T2 | Landingspagina's bevatten 24 aanbiedingen; de rest laadt bij scrollen zonder eigen URL | Render alle aanbiedingen server-side, of maak gepagineerde URL's (`/albert-heijn?pagina=2`) met gewone links en een eigen canonical. Render ook de carrousel | Hoog |
| T3 | `Disallow: /api/` blokkeert de bron van alle nageladen aanbiedingen | Vervalt grotendeels na T1 en T2. Tot die tijd: `Allow: /api/offers` boven de Disallow-regel | Hoog |
| T4 | www.bonusfinder.nu geeft status 200 zonder redirect; alleen de canonical wijst naar bonusfinder.nu | Zet in Vercel een permanente redirect van www naar het hoofddomein | Middel |
| T5 | `lastmod` in de sitemap is voor alle 146 URL's het moment van opvragen (19:50 en 22:45 UTC op dezelfde avond) | Vul `lastmod` met het moment waarop de aanbiedingen van die pagina voor het laatst wijzigden. Een onbetrouwbare lastmod wordt genegeerd | Middel |
| T6 | De cookiebanner was in de desktopmeting het grootste element bij het laden (LCP 3,8 s). Layoutverschuiving: 0,22 op desktop, 0,05 op mobiel | Maak de banner kleiner dan de eerste inhoud en reserveer ruimte voor kaarten. Meet daarna met PageSpeed Insights; deze cijfers zijn één meting | Middel |
| T7 | Elke pagina bevat 381 decoratieve logo-afbeeldingen voor de bewegende achtergrond en 9 preloads voor die logo's. De HTML is 220 tot 390 KB | Bouw de achtergrond uit één set logo's met CSS-herhaling. Verwijder de preloads | Middel |
| T8 | Productfoto's hebben geen breedte en hoogte en laden allemaal lazy, ook de eerste rij | Geef vaste afmetingen. Laad de eerste rij direct, met `fetchpriority="high"` op de eerste foto | Middel |
| T9 | `og:image` en `og:url` ontbreken; de Twitter-kaart vraagt een grote afbeelding die er niet is | Voeg een OG-afbeelding per paginatype toe, bijvoorbeeld "AH bonus week 50, 292 aanbiedingen" | Laag |
| T10 | `Offer.url` in de productschema wijst naar zoek-URL's (`/albert-heijn?q=AH+Boerenkool+300+gram`) die zelf een canonical naar de winkelpagina hebben | Wijs naar de canonical pagina, en later naar de productpagina (O6) | Laag |
| T11 | De ItemList in de schema bevat 8 tot 24 producten, los van het aantal op de pagina (Jumbo: 8 van 140) | Laat de ItemList alle weergegeven aanbiedingen bevatten, na T2 | Laag |
| T12 | /sign-in en /favorites geven status 200 met een canonical naar de homepage en zonder noindex | Zet `noindex` en verwijder de canonical naar de homepage | Laag |
| T13 | Combinaties wisselen per week tussen indexeerbaar en noindex. Onmogelijke combinaties, zoals /gall-en-gall/huisdier, geven status 200 | Kies een vaste set indexeerbare combinaties op basis van hoe vaak er aanbiedingen zijn. Geef onmogelijke combinaties een 404 | Laag |
| T14 | `Host:` in robots.txt is geen geldige regel; `changefreq` en `priority` in de sitemap worden door Google genegeerd | Verwijderen | Laag |

## On-page en paginatypes

De 145 indexeerbare pagina's dekken "[winkel] aanbiedingen" en 22 brede categorieën. Zoekvragen op productsoort, merk, actietype, volgende week en weeknummer hebben geen eigen pagina. Daar zit de groei, omdat elk van die typen tientallen tot honderden varianten heeft.

Het domein is nieuw en heeft nog geen posities te beschermen. URL's en titels aanpassen kost nu niets. Zodra pagina's vertoningen krijgen in Search Console geldt de BlueGen-regel: toevoegen, niet weghalen.

| ID | Bevinding | Verbeterpunt | Prioriteit |
| --- | --- | --- | --- |
| O1 | Geen pagina's per productsoort. "Alcohol" is één pagina met 343 aanbiedingen; bier, wijn en whisky hebben geen URL. Folderz heeft [/aanbiedingen/bier](https://www.folderz.nl/aanbiedingen/bier) | Start met 30 tot 50 productsoorten (bier, cola, koffiebonen, wasmiddel, luiers, kipfilet) op het bestaande categoriesjabloon. Kies ze op zoekvolume | Hoog |
| O2 | "Volgende week" is `?timeframe=upcoming` met een canonical naar deze week. Title en H1 blijven "deze week" | Maak /albert-heijn/volgende-week en dezelfde URL per winkel, met eigen title en H1. Albert Heijn zet de nieuwe folder op [vrijdagmiddag rond 13:00 uur](https://www.ah.nl/klantenservice/ah-bonus/bonusfolder) online; dat is het moment waarop deze pagina gevuld moet zijn | Hoog |
| O3 | Titles en H1's zeggen "deze week". Weeknummer en datums staan alleen in de description | Zet week en datums in H1 en intro: "Albert Heijn bonus week 50 (7 t/m 13 december 2026)". Houd "deze week" in de title | Middel |
| O4 | Geen pagina's per actietype, terwijl de MCP-server er al op kan zoeken | Maak /1-plus-1-gratis, /2e-halve-prijs en /50-procent-korting, ook per winkel | Middel |
| O5 | Geen merkpagina's | Maak pagina's voor merken die vaak in de aanbieding zijn, zoals Douwe Egberts, Coca-Cola en Hertog Jan | Middel |
| O6 | Aanbiedingen hebben geen eigen URL; elke kaart linkt direct naar de supermarkt. Supermarktscanner heeft `/product/{id}/{slug}`, Folderz `/winkels/{winkel}/aanbiedingen/{slug}-{id}/` | Maak pagina's per product, niet per wekelijkse actie: huidige prijs, winkels, en hoe vaak het de afgelopen weken in de aanbieding was. Begin nu met het bewaren van de historie | Middel |
| O7 | De koppen "Top deals deze week" en "Resultaten" zijn op elke pagina gelijk | Maak ze specifiek: "De 12 scherpste Albert Heijn aanbiedingen van week 50" en "Alle 292 Albert Heijn aanbiedingen" | Middel |
| O8 | De intro onder de H1 is één algemene zin: "Alle aanbiedingen van Albert Heijn op één plek." | Vervang door het antwoordblok uit A1 | Middel |
| O9 | Gegenereerde koppen lopen grammaticaal scheef: "Vegetarisch aanbiedingen bij Albert Heijn", "Baby & kind aanbiedingen bij Dirk" | Leg per categorie een leesbare vorm vast: "Vegetarische aanbiedingen", "Aanbiedingen voor baby en kind" | Laag |
| O10 | De merknaam staat in sommige titles wel en in andere niet (Jumbo wel, Albert Heijn niet) | Kies één patroon. De site heet "Bonusfinder"; gebruik die schrijfwijze overal | Laag |

### Volgorde van nieuwe paginatypes

1. **Volgende week (O2).** Negen pagina's, data is er al, kleinste klus.
2. **Productsoort (O1).** Zelfde sjabloon als categorie; vraagt een indeling van producten in soorten.
3. **Actietype (O4).** Data is er al.
4. **Merk (O5)** en **product (O6).** Vragen merkherkenning en opgeslagen historie.

Publiceer nieuwe typen alleen als er inhoud op staat. Hanteer dezelfde noindex-drempel als bij de winkel-categoriecombinaties.

## AEO: direct antwoord geven

De FAQ onderaan elke landingspagina stelt de juiste vragen en vult ze met live data. De antwoorden zijn alleen te kaal om los van de vraag begrepen te worden, en bovenaan de pagina staat geen antwoord.

De maatstaf komt uit de AI Mode-snippetregels: Google geeft het taalmodel per pagina fragmenten van ongeveer 160 tekens mee. Een fragment dat het onderwerp niet noemt, is buiten zijn context onbruikbaar.

### FAQ-antwoorden nu en zoals ze zouden moeten

| Vraag | Antwoord nu | Antwoord dat op zichzelf staat |
| --- | --- | --- |
| Wat is de grootste korting bij Albert Heijn deze week? | 50% korting op Alle De Vegetarische Slager*. | De grootste korting bij Albert Heijn deze week is 50% op alle producten van De Vegetarische Slager, geldig t/m 13 december. (123 tekens) |
| Waar is de korting op groente het grootst? | Bij Dirk: 50% korting op Oranje pompoen Holland. | De grootste korting op groente deze week is 50% op oranje pompoen bij Dirk, voor € 0,99 in plaats van € 1,99. (109 tekens) |
| Bij welke supermarkt is groente deze week in de aanbieding? | Deze week bij Dirk (17), Albert Heijn (16), Aldi (12), PLUS (12), … | Groente is deze week bij 8 supermarkten in de aanbieding: 86 acties, waarvan de meeste bij Dirk (17) en Albert Heijn (16). (122 tekens) |
| Staan de Albert Heijn aanbiedingen van volgende week al online? | Nog niet. Zodra Albert Heijn de folder van volgende week publiceert, staat die hier onder "Volgende week". | De Albert Heijn bonus van volgende week staat nog niet online; Albert Heijn publiceert de nieuwe folder op vrijdagmiddag. (121 tekens) |

| ID | Bevinding | Verbeterpunt | Prioriteit |
| --- | --- | --- | --- |
| A1 | Onder de H1 staat geen antwoord, alleen één algemene zin | Zet er twee tot drie zinnen met live cijfers: aantal aanbiedingen, week en datums, grootste korting. Eerste zin maximaal 160 tekens, met de winkelnaam erin | Hoog |
| A2 | FAQ-antwoorden noemen het onderwerp van de vraag niet | Herschrijf de vier antwoordsjablonen zoals in de tabel hierboven. Pas schema en zichtbare tekst tegelijk aan | Hoog |
| A3 | Ruwe data lekt in antwoorden: een sterretje ("Slager*"), een actielabel als productnaam ("OP=OP SINT voor € 0,80"), en "AH Boerenkool 300 gram voor € 2,49" terwijl de actie "2 voor 2,49" is | Verwijder sterretjes, sla labels zonder product over, en neem bij "x voor y" de actietekst op in het antwoord en in de schemaprijs | Hoog |
| A4 | De FAQ heeft twee tot vier vragen, allemaal over de aantallen van deze week | Voeg vaste vragen per winkel toe: wanneer de nieuwe aanbiedingen ingaan, tot wanneer ze gelden, of een klantenkaart nodig is, welke 1+1-gratis-acties er zijn. Link het antwoord naar de pagina van de winkel zelf | Middel |
| A5 | Categoriepagina's vergelijken winkels in een zin met getallen tussen haakjes | Voeg een tabel toe: winkel, aantal acties, laagste prijs, hoogste korting. Tabellen worden makkelijk overgenomen | Middel |
| A6 | Geen zichtbaar tijdstip van de laatste update; er is geen `<time>`-element op de pagina | Toon "Laatst bijgewerkt: 7 december 2026, 19:50" bij de H1, in een `<time datetime>`-element, en zet `dateModified` in de CollectionPage-schema | Middel |

### FAQ-schema levert geen uitklapbare resultaten meer op

Google toont sinds 7 mei 2026 geen FAQ-rich results meer; de markup mag blijven staan ([Search Engine Roundtable](https://www.seroundtable.com/google-drops-faq-rich-results-41298.html)). De waarde van de FAQ zit dus in de zichtbare tekst die een zoekmachine of AI-model kan overnemen, niet in de schema. Dat maakt A2 belangrijker dan het uitbreiden van de markup.

## GEO: geciteerd worden door AI-assistenten

Bonusfinder heeft wat de GEO-paper het zwaarst beloont: eigen, actuele cijfers. Ze staan nu in kaarten en tellers, niet in zinnen die een AI-antwoord kan overnemen.

In de [GEO-paper](https://arxiv.org/abs/2311.09735) (KDD 2024) verhoogden drie ingrepen het aandeel van een pagina in een AI-antwoord: citaten toevoegen (+41%), statistieken toevoegen (+31%) en bronnen noemen (+27%). Laag gerankte pagina's wonnen het meest. De cijfers komen uit een benchmark met een model uit 2023 en zijn een richting, geen belofte. De voorwaarde blijft dat de pagina eerst wordt opgehaald; daarom staan T1 tot T3 bovenaan.

| ID | Bevinding | Verbeterpunt | Prioriteit |
| --- | --- | --- | --- |
| G1 | Cijfers staan als losse tellers ("292 actief", "Groente 86") | Genereer per pagina twee tot drie zinnen met cijfers en datum: "In week 50 zijn 86 groente-aanbiedingen actief bij 8 supermarkten; Dirk heeft er 17." | Hoog |
| G2 | Er is geen pagina die de week samenvat, terwijl de data er is: 1.727 aanbiedingen bij 9 winkels | Publiceer elke week "Supermarktaanbiedingen week 50 in cijfers": aantal per winkel, hoogste en gemiddelde korting, categorie met de meeste acties. Bewaar elke week op een eigen URL | Hoog |
| G3 | Geen uitleg hoe de data tot stand komt | Maak een methodepagina: bronnen per winkel, drie keer per dag ophalen, hoe korting en eenheidsprijs worden berekend, wat niet is meegenomen (persoonlijke en lokale acties) | Middel |
| G4 | De bron van een aanbieding staat alleen als link op de kaart | Zet per pagina een bronregel in tekst: "Bron: ah.nl, opgehaald 7 december 2026, 19:50" | Middel |
| G5 | De MCP-server heeft geen eigen pagina. De footerlink gaat naar een anker op /aanbiedingen; /mcp is het endpoint zelf | Maak een indexeerbare pagina met uitleg, voorbeeldvragen en de drie tools | Middel |
| G6 | Mogelijke datafouten worden door AI zonder controle overgenomen. Voorbeeld: "Appelsientje, Dubbelfrisss of Taksi" voor € 1,89 toont € 9,45 per liter | Controleer eenheidsprijzen op uitschieters voordat ze getoond worden | Middel |
| G7 | llms.txt bestaat en beschrijft de URL-structuur en de MCP-server | Vul aan met de methodepagina en de weekcijfers zodra die bestaan. Verwacht er weinig van: voor zover bekend heeft geen grote zoekmachine bevestigd het bestand te gebruiken | Laag |
| G8 | robots.txt laat alle AI-crawlers toe | Zo laten. Controleer in de Vercel-firewall dat AI-bots niet op dat niveau worden geblokkeerd | Laag |

### Wat uit de GEO-paper hier niet past

- **Citaten.** Verzin er geen. Eén korte, echte uitspraak van de maker op de over-ons-pagina en bij de weekcijfers is genoeg.
- **Trefwoorden herhalen.** In de paper verlaagde dat de zichtbaarheid. De navigatie herhaalt "aanbiedingen" al vaak; voeg het niet toe aan elke kop.

### Waarom de weekcijfers de moeite waard zijn

Nieuwsmedia schrijven regelmatig over het aantal supermarktaanbiedingen, zoals de NOS over het [recordbedrag aan aanbiedingen](https://nos.nl/l/2511897). Een wekelijkse, gedateerde cijferpagina is het soort bron waar journalisten en AI-modellen naar verwijzen. Het is ook de meest haalbare manier om aan links te komen, en die heeft een nieuw domein nodig.

## E-E-A-T en vertrouwen

Een bezoeker, een kwaliteitsbeoordelaar van Google of een AI-model kan nu niet vaststellen wie Bonusfinder maakt. Voor een site die prijzen toont is dat het zwakste onderdeel, en het is in een middag op te lossen.

| ID | Bevinding | Verbeterpunt | Prioriteit |
| --- | --- | --- | --- |
| E1 | Het privacybeleid staat live met lege invulvelden: "[vul in: juridische naam / legal entity]", "[vul in: contact e-mailadres]" (twee keer) en "KvK: [vul in: KvK-nummer, indien van toepassing]". De pagina staat in de sitemap | Vul naam en contactadres in. De AVG vraagt dat de verantwoordelijke en een contactmogelijkheid genoemd worden; laat de tekst nakijken als je twijfelt. Dit is geen juridisch advies | Hoog |
| E2 | Geen over-ons-pagina | Schrijf in 150 tot 250 woorden wie de site maakt, waarom en sinds wanneer. Een hobbyproject met een naam erbij is geloofwaardiger dan een anonieme site. Link naar LinkedIn of GitHub | Hoog |
| E3 | Geen contactmogelijkheid op de site | Zet een e-mailadres in de footer en een regel "Fout gezien in een aanbieding? Meld het." | Hoog |
| E4 | Organization-schema bevat alleen naam, URL en logo | Voeg `sameAs` (profielen), `founder` en `contactPoint` toe zodra E2 en E3 er staan | Middel |
| E5 | Onafhankelijkheid wordt nergens benoemd. De gecontroleerde uitgaande links bevatten geen affiliate-parameters | Zeg het expliciet op de over-ons- en methodepagina, als het klopt: geen betaalde plaatsingen, geen affiliate-links | Middel |
| E6 | Geen voorbehoud bij prijzen | Voeg één regel toe in de footer: prijzen zijn overgenomen van de winkels; de prijs in de winkel is leidend | Laag |
| E7 | Vaste feiten staan op meerdere plekken (9 winkels, drie keer per dag bijgewerkt) | Haal ze uit één bron in de code, zodat de homepage, FAQ, llms.txt en methodepagina nooit van elkaar afwijken | Laag |

### Wat de concurrent hier laat zien

Supermarktscanner heeft pagina's voor over ons, contact, "hoe verzamelen wij data" en "in de media", een KvK- en btw-nummer in de footer en een rij medialogo's. Bonusfinder hoeft dat niet te evenaren. Een naam, een contactadres, een methode en een tijdstempel per pagina dekken de basis.

## Vergelijking met concurrenten

De concurrenten winnen niet op ontwerp maar op hoeveelheid leesbare inhoud en op het aantal paginatypes. Supermarktscanner zet ongeveer acht keer zoveel aanbiedingen in de HTML van een winkelpagina als Bonusfinder.

| Kenmerk | Bonusfinder | [Supermarktscanner](https://www.supermarktscanner.nl/plus-aanbiedingen) | [Folderz](https://www.folderz.nl/aanbiedingen/bier) |
| --- | --- | --- | --- |
| Aanbiedingen in de HTML van een overzichtspagina | 24 van 292 (/albert-heijn) | circa 193 (/plus-aanbiedingen) | circa 28 kaarten, een top 10 en circa 55 rijen prijshistorie (/aanbiedingen/bier) |
| Eigen pagina per product of aanbieding | Nee | Ja, `/product/{id}/{slug}` | Ja, `/winkels/{winkel}/aanbiedingen/{slug}-{id}/` |
| Pagina's per productsoort | Nee, 22 brede categorieën | Via zoekpagina's, `/product-vergelijken/{zoekterm}` | Ja, `/aanbiedingen/{productsoort}` |
| Prijshistorie | Nee | Ja, met label zeldzaam, af en toe of vaak | Ja, als tabel |
| Zichtbare datum van laatste update | Nee | Ja | Ja |
| FAQ op de pagina | 2 tot 4 vragen uit live data | 5 vragen | 5 vragen |
| Uitleg over beoordeling of methode op de pagina | Nee | Ja, "Hoe wij de échte korting berekenen" | Niet vastgesteld |

### Waar Bonusfinder beter is

- **Eerste aanbieding direct in beeld**, zonder tekstblok ervoor.
- **Eenheidsprijs op elke kaart.** Op de winkelpagina van Supermarktscanner stond die niet in de HTML, hoewel de pagina zegt ermee te rekenen.
- **FAQ-antwoorden uit data van deze week** in plaats van vaste tekst.
- **Een MCP-server** waarmee AI-assistenten de aanbiedingen live doorzoeken. Of de concurrenten die hebben is niet gecontroleerd.

De conclusie voor de volgorde van het werk: het ontwerp hoeft niet te veranderen. De inhoud die er al is moet in de HTML komen, en er moeten paginatypes bij.

## Actieplan

De volgorde is: eerst zorgen dat de inhoud opgehaald kan worden, dan vertrouwen, dan antwoorden, dan nieuwe pagina's. De inschatting van moeite is een schatting: klein is tot twee uur, middel een halve tot hele dag, groot meerdere dagen.

### Week 1: snelle correcties

| ID | Actie | Moeite |
| --- | --- | --- |
| E1 | Privacybeleid invullen: naam, e-mailadres, KvK indien van toepassing | Klein |
| E3 | E-mailadres en meldregel in de footer | Klein |
| T4 | Redirect van www naar bonusfinder.nu | Klein |
| T3 | `Allow: /api/offers` in robots.txt, als tijdelijke maatregel | Klein |
| T14 | `Host:` uit robots.txt; `changefreq` en `priority` uit de sitemap | Klein |
| A2, A3 | Vier FAQ-antwoordsjablonen herschrijven en ruwe data opschonen | Klein |
| M1 | Search Console instellen als domeinproperty en de sitemap indienen | Klein |

### Maand 1: sjablonen op orde

| ID | Actie | Moeite |
| --- | --- | --- |
| T1 | Aanbiedingen server-side op de homepage | Middel |
| T2 | Alle aanbiedingen server-side of via paginatie-URL's op landingspagina's; carrousel ook | Middel |
| A1, O3, O7, A6 | Eén sjabloonwijziging: antwoordblok onder de H1, week en datums, specifieke koppen, tijdstempel | Middel |
| G1, G4 | Zinnen met cijfers en een bronregel per pagina | Middel |
| E2, G3, E5 | Over-ons-pagina en methodepagina, met de uitspraak over onafhankelijkheid | Klein |
| O2 | "Volgende week" als eigen URL per winkel | Middel |
| T5 | Echte `lastmod` in de sitemap | Klein |
| T7, T8, T6 | Logo-achtergrond versimpelen, afmetingen op productfoto's, cookiebanner kleiner; daarna meten | Middel |
| T9, T10, T11, T12 | OG-afbeelding, schema-URL's, volledige ItemList, noindex op accountpagina's | Klein |

### Kwartaal 1: nieuwe paginatypes

| ID | Actie | Moeite |
| --- | --- | --- |
| O1 | 30 tot 50 productsoortpagina's | Groot |
| G2 | Wekelijkse cijferpagina met archief | Middel |
| O4 | Pagina's per actietype | Middel |
| G5 | Pagina over de MCP-server | Klein |
| A4, A5 | Vaste vragen per winkel en vergelijkingstabel per categorie | Middel |
| O6 | Historie bewaren, daarna productpagina's | Groot |
| O5 | Merkpagina's | Groot |
| T13 | Vaste set indexeerbare combinaties | Middel |

## Voorbeelden om over te nemen

De voorbeelden gebruiken de cijfers van /albert-heijn op 7 december 2026. Tekst tussen accolades komt uit de data.

### Winkelpagina: title, H1 en antwoordblok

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

De eerste zin van het antwoordblok telt 77 tekens en noemt winkel, week, datums en aantal. Dat is de zin die als fragment bruikbaar moet zijn.

### Pagina voor volgende week

```html
<title>AH bonus volgende week (14 t/m 20 december) | Bonusfinder</title>
<h1>Albert Heijn bonus volgende week: 14 t/m 20 december 2026</h1>
<link rel="canonical" href="https://bonusfinder.nu/albert-heijn/volgende-week">
```

Zolang de folder er niet is: toon wanneer hij verwacht wordt en link naar deze week. Zet de pagina dan niet op noindex, zodat de URL stabiel blijft.

### robots.txt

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

### Aanvulling op de schema

```json
{
  "@context": "https://schema.org",
  "@type": "CollectionPage",
  "name": "Albert Heijn bonus week 50",
  "url": "https://bonusfinder.nu/albert-heijn",
  "dateModified": "{ISO-tijdstip van de laatste wijziging}"
}
```

```json
{
  "@context": "https://schema.org",
  "@type": "Organization",
  "name": "Bonusfinder",
  "url": "https://bonusfinder.nu",
  "logo": "https://bonusfinder.nu/brand/bonusfinder-icon-512.png",
  "founder": { "@type": "Person", "name": "{naam}" },
  "sameAs": ["{LinkedIn-URL}", "{GitHub-URL}"],
  "contactPoint": { "@type": "ContactPoint", "email": "{e-mailadres}", "contactType": "customer support" }
}
```

### Controlelijst per sjabloon

- [ ] De eerste zin onder de H1 is een complete zin van maximaal 160 tekens en noemt het onderwerp
- [ ] Elke H2 is specifiek voor deze pagina
- [ ] Elk FAQ-antwoord herhaalt het kernwoord van de vraag in de eerste zin
- [ ] Alle aanbiedingen staan in de HTML die de server terugstuurt
- [ ] Er staat een zichtbaar tijdstip van de laatste update
- [ ] Elk cijfer heeft een datum en een bron
- [ ] Geen sterretjes, actielabels of afgebroken productnamen in lopende tekst

## Meten

Zonder Search Console is niet vast te stellen wat Google nu indexeert. Dat is de eerste meting; de rest volgt na de wijzigingen.

| Wat | Hoe | Wanneer |
| --- | --- | --- |
| Wat Google ziet | Search Console, URL-inspectie op de homepage en /albert-heijn: bekijk de gecrawlde HTML en tel de aanbiedingen | Nu, en opnieuw na T1 en T2 |
| Indexering | Search Console, rapport Pagina's: aantal geïndexeerde URL's tegenover 146 in de sitemap | Wekelijks |
| Vertoningen en klikken | Search Console per URL, vensters van 28 dagen | Zes tot acht weken na elke sjabloonwijziging |
| Snelheid | PageSpeed Insights, mobiel, op de homepage en /albert-heijn | Voor en na T6 tot T8 |
| Structured data | Rich Results Test op /albert-heijn | Na T10 en T11 |
| AI-zichtbaarheid | Vijf vaste vragen in ChatGPT, Perplexity en Google AI Mode. Noteer of Bonusfinder genoemd of gelinkt wordt, en op welke plek in het antwoord | Nu als nulmeting, daarna elke acht weken |

Voorbeelden van vaste vragen: "Waar is koffie deze week in de aanbieding?", "Wat is de AH bonus deze week?", "Welke supermarkt heeft deze week de meeste aanbiedingen?", "Waar vind ik alle supermarktaanbiedingen op één plek?", "AH bonus volgende week". Antwoorden verschillen per sessie; stel elke vraag twee tot drie keer.

## Open vragen

- Is het domein al geverifieerd in Search Console, en zijn er pagina's geïndexeerd?
- Wordt de prijshistorie van aanbiedingen al bewaard? Dat bepaalt wanneer O6 kan beginnen.
- Heeft elke aanbieding in de data een merk en een productsoort, of moet die indeling nog gemaakt worden (O1, O5)?
- De Engelse versie wisselt in de browser en heeft geen eigen URL's. Moet die vindbaar zijn in Google? Zo ja, dan zijn aparte URL's en hreflang nodig.
- Klopt het dat er geen affiliate-links of betaalde plaatsingen zijn (E5)?

## Bronnen

- Eigen meting van bonusfinder.nu, 7 december 2026: HTML van de server, weergegeven pagina, robots.txt, sitemap.xml, llms.txt
- [Supermarktscanner, Plus aanbiedingen](https://www.supermarktscanner.nl/plus-aanbiedingen) en [homepage](https://www.supermarktscanner.nl/)
- [Folderz, bier aanbiedingen](https://www.folderz.nl/aanbiedingen/bier)
- [Albert Heijn klantenservice, Bonusfolder](https://www.ah.nl/klantenservice/ah-bonus/bonusfolder)
- [Search Engine Roundtable, Google drops FAQ rich results](https://www.seroundtable.com/google-drops-faq-rich-results-41298.html)
- [Aggarwal e.a., GEO: Generative Engine Optimization](https://arxiv.org/abs/2311.09735), KDD 2024
- [Dan Petrovic, How AI Mode Selects Snippets](https://dejan.ai/blog/how-ai-mode-selects-snippets/), DEJAN, 28 mei 2025
- Interne BlueGen-documenten: blog-optimalisatieplaybook, AI Mode-snippetregels, E-E-A-T-standaard en GEO-tactieken
