---
title: "Voorbeeldartikel: zo ziet een post in de Bespaargids eruit"
description: "Een concept dat alleen in development zichtbaar is. Het laat elke opmaak zien die een post kan gebruiken: koppen, lijsten, een tabel, links en een FAQ."
date: 2026-12-11
topic: aanbiedingen
stores: [albert-heijn, jumbo]
categories: [koffie]
faq:
  - q: "Waarom staat dit artikel niet op de live site?"
    a: "Het heeft `draft: true` in de frontmatter. Concepten zijn alleen zichtbaar met `npm run dev`."
  - q: "Waar staat de uitleg over het formaat?"
    a: "In **content/bespaargids/README.md**, naast de posts zelf."
draft: true
---

# Deze kop verdwijnt, de pagina heeft de titel al als H1

Dit is de inleiding. Een goede inleiding geeft in twee of drie zinnen antwoord op de vraag
uit de titel, zodat een lezer (en een zoekmachine) meteen weet wat het artikel oplevert.
Links naar de eigen pagina's van de site gaan zo: [de AH bonus van deze week](/albert-heijn)
of [alle koffie aanbiedingen](https://checkdebonus.nl/koffie).

## Wat betekenen de actietypes?

Een tabel scrolt op een smal scherm binnen de kolom:

| Actie | Wat je betaalt | Korting per stuk als je alles gebruikt |
| --- | --- | --- |
| 1+1 gratis | één product, je krijgt er twee | 50% |
| 2e halve prijs | anderhalf product voor twee | 25% |
| 2+1 gratis | twee producten, je krijgt er drie | 33% |

### Een subkop

Subkoppen (`###`) staan niet in de inhoudsopgave, `##`-koppen wel.

## Lijsten en nadruk

- Een opsomming met **vetgedrukte** tekst
- En een tweede punt, met een [externe link](https://www.consumentenbond.nl/)
  - Een ingesprongen punt

1. Een genummerde stap
2. Nog een stap

> Een citaat of uitgelicht kader valt op door de groene rand.

## Afsluiting

Sluit af met wat de lezer nu kan doen. Onder het artikel volgen de veelgestelde vragen uit
de frontmatter, het blok met aanbiedingen (uit `stores` en `categories`) en "Lees ook".
