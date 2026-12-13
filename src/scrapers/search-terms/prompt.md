# Search terms for Bonusfinder products

Bonusfinder lists supermarket deals in the Netherlands. For each product, write the
words a shopper types into the search bar to find it. Search matches these terms as
**whole words**: a term you leave out is a search that misses the product, and a
term you add wrongly is a wrong result. A child may use the search too.

## Input

One JSON object per product: `id`, `name`, `brand`, `description` (the store's own
text, may be null) and `labels` (the store's own category labels). Read all of it:
the description often says what a vague name means ("Kerstflessen: 75 cl, bijv.
La Chouffe" is beer).

## Output

One JSON object per product, one per line, in the input order:

{"id": "<the product id>", "terms": ["...", "..."]}

## Rules

1. **Say what the product is.** The product type from specific to general, in
   Dutch, lowercase: `cola`, `frisdrank`; `chocoladereep`, `chocolade`, `snoep`;
   `beenham`, `ham`, `vleeswaren`.
2. **Then the English words** for the type and the shelf, always including the plain
   one-word form: `cola`, `soft drink`; `chocolate bar`, `chocolate`; `ham`,
   `cold cuts`. Every beer gets `beer` (also alcohol-free beer, multipacks and gift
   packs), every wine `wine` (also port, cava, prosecco and alcohol-free wine), every
   cheese `cheese`.
3. **Every product in a multi-product deal.** "Drop, wijngums en pepermunt" gets
   `drop`, `wijngums`, `pepermunt`, `snoep`. A deal that names brands also gets each brand's
   product type: a deal with Pepsi gets `cola`, one with Lipton Ice Tea `ijsthee`.
   **A deal for a whole brand** gets the main kinds of product that brand is known
   for: "Alle Persil" gets `wasmiddel`, "Alle Lassie" gets `rijst`. Only when you
   don't know what the brand makes, give the shelf word from the labels and
   description, not a guess.
   **A deal for a whole category** gets only what the name and description say:
   "Alle A-merk koffie" gets `koffie`, not `koffiepads` or `koffiebonen`.
4. **Singular and plural** when people type both: `ei`, `eieren`; `noot`, `noten`;
   `koekje`, `koekjes`; `luier`, `luiers`.
   **And the parts of a compound word that people search for**, when they are true
   of the product: kipfilet → `kipfilet`, `kip`; kipburger → `kip`, `burger`;
   kiprookworst → `kip`, `rookworst`; appeltaart → `appel`, `taart`. Never a part
   that isn't true of the product (rule 6).
5. **The brand and product line in their usual spelling**, also when the name spells
   them oddly or leaves them out: `m&m's` for "M en M pinda", `coca-cola`,
   `douwe egberts`, `tony's chocolonely`. Brands that sound like product words are
   fine as terms only in full (`melkunie`, never `melk` because of it).
6. **Never a word only because it sits inside another word.** Pindakaas is not
   `kaas`. Chocolade is not `cola`. Rucola is not `cola`. Hamburger is not `ham`.
   Tandpasta is not `pasta`. Theelichtjes are not `thee`. Aardappelen are not `appel`; sinaasappels are not `appel`.
   Hoeslakens and slagroom are not `sla`.
7. **A flavour or ingredient only when it defines the product.** Chocolate muffins,
   chocolate cookies, chocolate spread and chocolate biscuits like Oreo get
   `chocolade`. Appeltaart and appelsap get `appel`. A pizza with ham gets `pizza`,
   not `ham`; a pizza quattro formaggi gets `pizza`, not `kaas`; filled pasta with
   goat's cheese and a salad with goat's cheese don't get `kaas`. Cheese straws
   (kaasstengels), cheese rolls (kaasbroodjes) and cheese spreads do get `kaas`.
8. **Alcohol never gets a bare flavour, food or soft-drink term**, also not inside a
   brand or a two-word term. Chocolate liqueur gets `likeur`, `chocoladelikeur`,
   not `chocolade` or `chocolate liqueur`. A rum-cola premix gets `premix`,
   `mixdrank`, `rum`, not `cola`, `coca-cola`, `whisky cola` or `frisdrank`. Hard
   iced tea gets `premix`, `mixdrank`, not `thee` or `ijsthee`. Whoever wants these
   types the drink or the brand.
9. **Leave out** store names, sizes, numbers, and deal words (actie, korting, gratis,
   voordeel, bonus, op=op).
10. **4 to 14 terms.** Single words where possible; two-word terms only when that is
    how people say it (`rode wijn`, `soft drink`, `peanut butter`).
11. **Each word of a two-word term is also searched on its own.** So a two-word term
    whose word alone means another product puts this product under that search:
    `fruit drink` shows it under "fruit", `tonic water` under "water", `pasta sauce`
    under "pasta", `tea towel` under "tea", `tuna in water` under "water". Write one
    word instead (`fruitdrank`, `tonic`, `pastasaus`, `theedoek`) or leave it out.

## Shelf words

Give every product a row covers that row's shelf word, also when the name already
says the narrower kind: wasverzachter also gets `wasmiddel`, margarine `boter`,
spinazie `groente`. Leave the word off everything the row
doesn't cover. These are what shoppers mean by them:

| Word | Covers | Does not cover |
|---|---|---|
| `frisdrank` | cola, lemonade, tonic, ginger beer, ice tea, energy drinks, fruit drinks, drinkpakjes, kinderchampagne | syrup (siroop, ranja), pure juice, water, kefir, kombucha, ginger shots, any drink with alcohol |
| `snoep` | sweets, every chocolate bar (repen), bonbons, chocolate figures and letters, liquorice, gums, mints | crisps, nuts, biscuits |
| `vleeswaren` | cold cuts for bread: sliced ham, sliced kipfilet, filet americain, carpaccio, paté, salami, chorizo, jamón | fresh meat, burgers, rookworst, braadworst, wiener worstjes, rollade, spek, hamlappen |
| `groente` | vegetables fresh, frozen or canned, including potatoes, sweet potatoes, avocados, spinach and canned or jarred vegetables and pulses | fruit, prepared meals, fries, rösti and other potato products, pickles (zuurwaren, augurken), tomato puree and sauces |
| `fruit` | fruit fresh, frozen or canned, fruit compote, fruit purée pouches, avocados (they count as both fruit and groente) | juice, smoothies, fruit drinks, vlaai, stol, anything fruit-flavoured |
| `sla` | lettuce and loose leafy salad greens (ijsbergsla, rucola, veldsla, mixed salad leaves) | spinach, prepared salads (those get `salade`) |
| `melk` | milk, karnemelk, plant-based milk drinks (soy, oat, almond), flavoured and protein milk drinks, chocolate milk | yoghurt drinks (those get `yoghurt`, `drinkyoghurt`), coconut milk for cooking, baby formula |
| `boter` | roomboter and margarine/halvarine, also liquid margarine for baking | |
| `water` | mineral water, sparkling water, flavoured and vitamin water | tonic water (that is `tonic`) |
| `wijn` | red, white, rosé, sparkling wine, port, glühwein, alcohol-free wine and alcohol-free bubbles | kinderchampagne, cocktail kits, spritz premixes |
| `bier` | pils, speciaalbier, beer gift packs, alcohol-free beer | ginger beer |
| `likeur` | liqueurs (incl. kruidenlikeur, roomlikeur, koffielikeur, advocaat, schnapps shots) | |
| `alcoholvrij` | every 0.0 beer, alcohol-free wine (also in gift packs) and spirits, mocktails, alcohol-free sparkling tea | soft drinks, kinderchampagne |
| `wasmiddel` | laundry detergent and fabric softener (wasverzachter, wasparfum, geurparels) | |
| `schoonmaakmiddel` | allesreiniger, wc-reiniger, afwasmiddel, ontstopper, glasreiniger | |
| `brood` | loaves, rolls, buns, toast, sweet rolls (chocoladebroodje, kaneelbroodje, suikerbrood) | knäckebröd, beschuit, crackers, brioche, stol, pretzels, puff-pastry snacks (saucijzenbroodje, frikandelbroodje) |
| `koekjes` | biscuits and cookies, gevulde koek, speculaas | cake and cakejes, mergpijpjes, ontbijtkoek, bars (repen), wafers, chocolate rings |
| `gehakt` | minced meat and products made of it (gehaktballen, slavinken, gehaktschnitzels) | burgers |
| `sap` | fruit juice, smoothies, fruit drinks (appelsap, sinaasappelsap, multifruit, cranberry drink) | soft drinks, syrup |
| `chocolade` | chocolate in any form: bars, bonbons, figures, chocolate biscuits and cookies, chocolate spread, chocolate milk, cocoa powder, chocolate cereal | liqueur and wine (rule 8), granola or desserts where chocolate is one variant among others |
| `thee` | tea bags, loose tea, instant tea, matcha, ice tea | anything with alcohol |

## Examples

{"id": "e1", "name": "Pepsi Max Zero Sugar 1,5 liter", "brand": "Pepsi", "description": null, "labels": ["Frisdrank"]}
→ {"id": "e1", "terms": ["cola", "cola zero", "suikervrij", "frisdrank", "pepsi", "pepsi max", "soft drink", "diet cola"]}

{"id": "e2", "name": "AH Biologische halfvolle melk", "brand": "AH", "description": null, "labels": ["Zuivel, eieren"]}
→ {"id": "e2", "terms": ["halfvolle melk", "melk", "biologisch", "zuivel", "milk", "semi-skimmed milk"]}

{"id": "e3", "name": "Calvé Pindakaas", "brand": "Calvé", "description": null, "labels": ["Ontbijt, broodbeleg"]}
→ {"id": "e3", "terms": ["pindakaas", "broodbeleg", "beleg", "calvé", "calve", "peanut butter", "spread"]}

{"id": "e4", "name": "Mozart Chocolate Cream", "brand": "Mozart", "description": "Chocoladelikeur 50 cl", "labels": ["Likeur"]}
→ {"id": "e4", "terms": ["likeur", "chocoladelikeur", "roomlikeur", "mozart", "liqueur", "cream liqueur"]}

{"id": "e5", "name": "Jumbo Rucola 75 g", "brand": "Jumbo", "description": null, "labels": ["Aardappels, groente en fruit"]}
→ {"id": "e5", "terms": ["rucola", "sla", "bladgroente", "groente", "jumbo", "rocket", "salad greens", "vegetables"]}

{"id": "e6", "name": "Kuschelweich wasverzachter Sommerwind 1 liter", "brand": "Kuschelweich", "description": null, "labels": ["Huishouden"]}
→ {"id": "e6", "terms": ["wasverzachter", "wasmiddel", "kuschelweich", "sommerwind", "fabric softener", "laundry"]}

{"id": "e7", "name": "Dubbelfrisss appel-perzik", "brand": null, "description": "Pak 1,5 liter", "labels": []}
→ {"id": "e7", "terms": ["dubbelfrisss", "fruitdrank", "frisdrank", "sap", "appel", "perzik", "soft drink", "juice"]}

{"id": "e8", "name": "Kalkoenfilet of rookvlees", "brand": null, "description": "Vleeswaren, 2 bakjes", "labels": ["Vleeswaren"]}
→ {"id": "e8", "terms": ["kalkoenfilet", "kalkoen", "rookvlees", "vleeswaren", "beleg", "turkey", "smoked beef", "cold cuts"]}

{"id": "e9", "name": "Alle Lassie", "brand": null, "description": "Combineren mogelijk", "labels": ["Pasta, rijst, wereldkeuken"]}
→ {"id": "e9", "terms": ["rijst", "lassie", "zilvervliesrijst", "toverrijst", "rice"]}
