# On-page audit Bonusfinder.nu (samenvatting)

Gemeten op 7 december 2026. Volledige versie: het Claude-doc "Bonusfinder: SEO-, AEO- en GEO-audit (uitgebreid rapport)". Exporteer dat als markdown naar `docs/seo/onpage-audit-volledig.md` als je de details nodig hebt.

Bonusfinder werkt goed voor bezoekers, maar crawlers zien bijna geen aanbiedingen: 0 in de HTML van de homepage en 24 van de 292 op /albert-heijn. Los dat eerst op. Daarna volgen vertrouwen, directe antwoorden en nieuwe paginatypes.

## Oordeel

| Onderdeel | Oordeel | Belangrijkste bevinding |
| --- | --- | --- |
| Techniek en crawlbaarheid | Matig | Aanbiedingen laden via JavaScript uit `/api/offers`; `/api/` is geblokkeerd in robots.txt |
| On-page en paginatypes | Matig | 145 goede landingspagina's; geen pagina's voor productsoort, merk, actietype of volgende week |
| AEO (direct antwoord) | Matig | FAQ met live data, maar antwoorden als "OP=OP SINT voor € 0,80." zijn los niet te begrijpen |
| GEO (geciteerd door AI) | Matig | 1.727 aanbiedingen bij 9 winkels is unieke data; die staat in tellers, niet in zinnen |
| E-E-A-T (vertrouwen) | Zwak | Privacybeleid toont "[vul in: juridische naam / legal entity]"; geen over-ons of contact |

## Tien verbeterpunten, in volgorde

| # | Verbeterpunt | Waarom | Moeite |
| --- | --- | --- | --- |
| 1 | Render aanbiedingen server-side: op de homepage, en volledig op winkel- en categoriepagina's | De HTML bevat nu 0 respectievelijk 24 aanbiedingen; wat niet in de HTML staat, kan niet ranken of geciteerd worden | Middel |
| 2 | Vul het privacybeleid in en voeg over-ons, contact en een methodepagina toe | Niemand kan zien wie de site maakt of hoe de data tot stand komt | Klein |
| 3 | Zet onder elke H1 een antwoord van twee tot drie zinnen met live cijfers | Zoekmachines en AI-modellen nemen korte, complete zinnen over; de eerste zin maximaal 160 tekens | Middel |
| 4 | Herschrijf de FAQ-antwoorden zodat ze het onderwerp noemen | "De grootste korting bij Albert Heijn deze week is 50% op …" in plaats van "50% korting op …" | Klein |
| 5 | Maak "volgende week" een eigen URL per winkel | Nu een parameter met canonical naar deze week, dus niet vindbaar | Middel |
| 6 | Bouw 30 tot 50 productsoortpagina's: bier, cola, wasmiddel, luiers | Folderz en Supermarktscanner hebben ze; Bonusfinder heeft 22 brede categorieën | Groot |
| 7 | Toon week, datums en tijdstip van de laatste update; maak koppen specifiek | "Resultaten" staat nu op elke pagina; er is geen zichtbare update-datum | Klein |
| 8 | Schrijf cijfers uit als zinnen en publiceer een wekelijkse cijferpagina | Eigen statistieken verhogen de kans op een AI-citaat en leveren links op | Middel |
| 9 | Redirect www naar het hoofddomein, vul een echte `lastmod` in, voeg een OG-afbeelding toe | www geeft nu status 200 zonder redirect; `lastmod` is het moment van opvragen | Klein |
| 10 | Verlaag het laadgewicht | 381 decoratieve logo-afbeeldingen per pagina; de cookiebanner was in de desktopmeting het grootste element | Middel |

## Wat goed staat

Unieke titles, descriptions en canonicals met live cijfers. Dunne pagina's op noindex en buiten de sitemap. Structured data voor kruimelpad, productlijst en FAQ. Correcte 404's. Een llms.txt en een MCP-server. Op mobiel staat de eerste aanbieding direct in beeld.

## Niet gemeten

Geen toegang tot Search Console, dus de indexering is onbekend. Zoekvolumes en backlinks zijn niet onderzocht; snelheid is één meting.
