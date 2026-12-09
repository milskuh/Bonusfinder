// src/scrapers/categorize.fixtures.ts
// The contract of the keyword fallback (categorize.ts), frozen with it. The test in
// categorize.fixtures.test.ts runs categorize() over every row and asserts the
// expected Category. New category reports no longer go here: they go into the
// labelled test set (classifier/golden-set.json), see CATEGORIZATION.md.
//
// `expected` is a Category enum value (as a string). `source`/`section` are threaded
// into categorize()'s options so a row can exercise the source-trust tier.
import type { Category } from "@prisma/client";

export interface CategoryFixture {
  name: string;
  brand?: string;
  source?: string;
  section?: string;
  expected: Category; // a Category enum value
  /** Short note on why this row exists / what it guards. */
  note?: string;
}

export const CATEGORY_FIXTURES: readonly CategoryFixture[] = [
  // --- The seven reported misclassifications (see FIX_CATEGORIZATION.md §1) -----
  // Kitchenware and tools are OVERIG since D2 (9 Dec 2026): Huishouden is consumables only.
  { name: "Brabantia Nova koekenpan 28cm", expected: "OVERIG", note: "was Snacks: 'koek' → koekenpan" },
  { name: "Nexxt ijscrusher en slushymaker", expected: "OVERIG", note: "was Diepvries: 'ijs' → ijscrusher" },
  { name: "Alle Waterwipes en Happy Earth", expected: "BABY_KIND", note: "was Dranken: 'water' → waterwipes" },
  { name: "Nexxt Telescopische waterborstel 7 meter", expected: "OVERIG", note: "was Dranken: 'water' → waterborstel" },
  { name: "Benson spanband 5 meter", expected: "OVERIG", note: "was Dranken: 'spa' → spanband" },
  { name: "Alle Cheetos, Hamka's, Bugles en Wokkels 100 gram", expected: "SNACKS_SNOEP", note: "was Vlees: 'ham' → Hamka's" },
  { name: "STELZ Hard Lemonade Strawberry Cassis", source: "gall", expected: "ALCOHOL", note: "was Frisdrank: SODA beat ALCOHOL" },
  { name: "Bombay Sapphire & Tonic", source: "gall", expected: "ALCOHOL", note: "was Frisdrank: 'tonic'" },
  { name: "Gin Tonic", source: "gall", expected: "ALCOHOL", note: "was Frisdrank: 'tonic'" },
  { name: "Alle Biodermal en Vision zonbescherming", expected: "DROGISTERIJ", note: "was Vis: 'vis' → Vision" },

  // These same alcohol cases must ALSO resolve on the name alone (no source), via
  // the reordered ALCOHOL-before-SODA rules + spirit phrases/brands.
  { name: "STELZ Hard Lemonade Strawberry Cassis", expected: "ALCOHOL", note: "name-only: 'hard lemonade' + 'stelz'" },
  { name: "Bombay Sapphire & Tonic", expected: "ALCOHOL", note: "name-only: 'bombay sapphire'" },
  { name: "Gin Tonic", expected: "ALCOHOL", note: "name-only: 'gin' word + 'gin tonic' phrase" },

  // --- Chocolate with a "melk" flavour label landed in ZUIVEL (2026-12-07) --------
  { name: "Melk- of witte chocolade", expected: "SNACKS_SNOEP", note: "Aldi; was Zuivel: 'melk'" },
  { name: "Verkade letters melk", expected: "SNACKS_SNOEP", note: "Hoogvliet; was Zuivel: 'melk'" },
  { name: "Tony's Filled Repen of Melk Popcorn Reep", expected: "SNACKS_SNOEP", note: "Jumbo; was Zuivel: 'melk'" },
  { name: "Chocolademelk", expected: "ZUIVEL", note: "a milk drink, not a sweet (like Chocomel)" },

  // --- Short keyword prefixes swallowing unrelated words (2026-12-07) --------------
  // EIEREN: prefix("ei") matched every word starting with "ei". These were live on
  // the Eieren page this week.
  { name: "Alle After Eight", expected: "OVERIG", note: "Jumbo; was Eieren: 'ei' → eight" },
  { name: "Eindejaarswijnen", expected: "ALCOHOL", note: "DekaMarkt; was Eieren: 'ei' → eindejaars-" },
  { name: "Alle AH Uit Eigen Keuken maaltijden", expected: "OVERIG", note: "AH; was Eieren: 'ei' → eigen" },
  { name: "Alle A-merk sport eiwitrepen", expected: "SNACKS_SNOEP", note: "was Eieren: 'ei' → eiwit" },
  { name: "Hartige edelsalami", brand: "GUT DREI EICHEN", expected: "VLEES", note: "was Eieren via the brand hint 'Eichen'" },
  { name: "Mini-cabanossi", brand: "HOFSTEE DE DRIE EIKEN", expected: "VLEES", note: "was Eieren via the brand hint 'Eiken'" },
  { name: "Jumbo eierkoeken", expected: "BROOD_BANKET", note: "was Eieren: a bakery item" },
  { name: "Mini-eierwafels", expected: "BROOD_BANKET", note: "was Eieren: a bakery item" },
  { name: "Geheugenspel of boter-kaas-en-eieren", expected: "OVERIG", note: "a toy; was Eieren" },
  { name: "Nederlandse scharreleieren", expected: "EIEREN" },
  { name: "Wegdam Vrije Uitloop Eieren", expected: "EIEREN" },
  { name: "Gijs Boerderij eieren", expected: "EIEREN" },
  // Other rules with the same flaw.
  { name: "Slazenger hoodie of joggingbroek", expected: "OVERIG", note: "was Groente: 'sla' → Slazenger" },
  { name: "Jumbo gegrilde slagersachterham", expected: "VLEES", note: "was Groente: 'sla' → slagers" },
  { name: "Slagers kwaliteit Reepjes en blokjes", expected: "VLEES", note: "was Groente; 'reep' → reepjes is not chocolate" },
  { name: "Alle Katja 250-295 gram", expected: "SNACKS_SNOEP", note: "was Huisdier: 'kat' → Katja" },
  { name: "Katenspek", expected: "VLEES", note: "was Huisdier: 'kat' → katenspek" },
  { name: "Katoenen hoeslaken", expected: "OVERIG", note: "was Huisdier: 'kat' → katoen" },
  { name: "AH Monstera of catpalm", expected: "OVERIG", note: "was Frisdrank: 'monster' → Monstera" },
  { name: "Farfalle fantasia", brand: "CUCINA", expected: "OVERIG", note: "was Frisdrank: 'fanta' → fantasia" },
  { name: "Alle Rummo pasta", expected: "PASTA_RIJST", note: "was Alcohol: 'rum' → Rummo" },
  { name: "Chef & Sommelier Rode wijnglazen (47 cl)", expected: "OVERIG", note: "was Alcohol: 'wijn' → wijnglazen" },
  { name: "Theelichten 100-pack", expected: "OVERIG", note: "was Dranken: 'thee' → theelichten" },
  { name: "Dr. Oetker Just for me brownie", expected: "OVERIG", note: "was Dranken: 'jus' → just" },
  { name: "Brabantia melkopschuimer", expected: "OVERIG", note: "was Zuivel: 'melk' → melkopschuimer" },
  { name: "Lichtring of vlamverlichting", expected: "OVERIG", note: "was Zuivel: 'vla' → vlam" },
  { name: "AH Halve vlaaien", expected: "BROOD_BANKET", note: "was Zuivel: 'vla' → vlaaien" },
  { name: "Roomkaas", brand: "PHILADELPHIA", expected: "KAAS", note: "was Zuivel: 'room' ran before KAAS" },
  { name: "Roombrie", expected: "KAAS", note: "was Zuivel: 'room' ran before KAAS" },
  { name: "AH Roomboterappeltaart naturel", expected: "BROOD_BANKET", note: "was Zuivel: 'room'/'boter'" },
  { name: "Krabpaal", brand: "CACHET", expected: "OVERIG", note: "was Vis: 'krab' → krabpaal" },
  { name: "Opvouwbaar vissersstoeltje", expected: "OVERIG", note: "was Vis: 'vis' → vissers-" },
  { name: "Potroos XL", expected: "OVERIG", note: "was Houdbaar: 'pot' → potroos" },
  { name: "Felt-tip pennen", expected: "OVERIG", note: "was Pasta & rijst: 'penne' → pennen" },
  { name: "Jamón serrano flinterdun", expected: "VLEES", note: "was Ontbijt: 'jam' → jamon" },
  { name: "Shelll Ijskrabber 13x26cm", expected: "OVERIG", note: "was Diepvries: 'ijs' → ijskrabber" },
  { name: "Kips Vega", expected: "VEGETARISCH", note: "was Vlees" },
  { name: "Familia Vega Rioja Tempranillo", expected: "OVERIG", note: "a wine, not vegetarian ('vega')" },
  { name: "La Vache qui rit Cheez Dippers of Babybel", expected: "KAAS", note: "was Baby & kind: 'baby' → Babybel" },
  { name: "Hak potten 630-720 gram", expected: "HOUDBAAR", note: "jars still count as pantry" },

  // --- Control rows: currently-correct classifications a refactor must not break --
  { name: "Kipfilet naturel", expected: "VLEES" },
  { name: "Rundergehakt 500 gram", expected: "VLEES" },
  { name: "Verse aardbeien 400 gram", expected: "FRUIT" },
  { name: "Coca-Cola Zero 1,5 L", expected: "SODA" },
  { name: "Ginger ale", expected: "SODA", note: "'gin' must NOT drag this into ALCOHOL" },
  { name: "Halfvolle melk", expected: "ZUIVEL" },
  { name: "Goudse belegen 48+", expected: "KAAS" },
  { name: "Volkorenbrood heel", expected: "BROOD_BANKET" },
  { name: "Spa Reine bronwater", expected: "DRANKEN" },
  { name: "Douwe Egberts filterkoffie", expected: "KOFFIE" },
  { name: "Heineken pilsener krat", expected: "ALCOHOL" },
  { name: "Tomatensoep", expected: "HOUDBAAR", note: "suffix '*soep'" },
  { name: "Tofu naturel", expected: "VEGETARISCH" },
  { name: "Rode ui", expected: "GROENTE", note: "'ui' whole-word onion" },
  { name: "Champignons 250 gram", expected: "GROENTE", note: "'ham' must NOT match champignon" },
  { name: "Spaghetti Bolognese", expected: "PASTA_RIJST", note: "'spa' must NOT drag this into DRANKEN" },
];
