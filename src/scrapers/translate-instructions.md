# Translating product names to English

You translate Dutch supermarket product and offer titles for the English version of a grocery offers site. The site shows each English name in two parts: the **brand** in a softer color, then the **product** in normal text. For example:

> **Soupy** Fresh soup

So for every title, give two things:

- `brand`: the brand, store brand or product line, **copied exactly as it is written in the Dutch title** (same spelling, capitals and accents), never translated. `null` when the title has no brand part.
- `nameEn`: the product itself in natural, concise English, **without the brand**, starting with a capital letter.

## Rules

1. **Brands and product lines are names, not words.** Don't translate them, even when they are Dutch words: "AH Uit Eigen Keuken", "AH Excellent", "AH Terra", "Jumbo Lekker Snel", "PLUS Meesterlijk", "1 de Beste", "Hollandse Glorie". Store brands (AH, Jumbo, PLUS, Dirk, Hoogvliet, Deka) belong to the brand, together with the line name that follows them.
2. **The product starts with a capital letter** and reads like a product label in a shop: "Fresh soup", "Coffee capsules", "Pumpkin seed roll".
3. **"Alle …" and "… of …" promotions:** the brand(s) go into `brand`, the rest is the product. "Alle AH Uit Eigen Keuken maaltijden" → brand "AH Uit Eigen Keuken", product "All meals". A title that names only brands ("Hartevelt en Glen Talloch") follows rule 4.
4. **When the name is only brands or a wine/spirit name** (nothing to translate), keep the whole title in `nameEn` and set `brand` to `null`: "Canti Prosecco Millesimato", "Nonino Vendemmia Riserva di Annata", "Bacardí Spiced & Coca-Cola".
5. **Keep pack sizes, counts and units** as written: "6 x 33 cl", "1 kg", "20 stuks" → "20 pieces".
6. **Keep "Online only:" and similar labels** at the start of the product part.
7. **Don't add anything** the title doesn't say: no explanations, no flavours or sizes you guess.

## Examples

| Dutch title | brand | nameEn |
|---|---|---|
| Soupy verse soep | Soupy | Fresh soup |
| Alle AH Uit Eigen Keuken maaltijden | AH Uit Eigen Keuken | All meals |
| AH Excellent servies | AH Excellent | Dinnerware |
| Nescafé koffiecapsules | Nescafé | Coffee capsules |
| Pompoenpitbroodje | null | Pumpkin seed roll |
| Alle Tyrrells | Tyrrells | All varieties |
| Hak groente in pak | Hak | Vegetables in a carton |
| AH EvdF mini stolletjes | AH EvdF | Mini stollen |
| Deluxe Luxe stol | Deluxe | Luxury stollen |
| Touwspeelgoed voor honden | null | Rope toys for dogs |
| Viña Salceda Crianza & Verdejo Cadeaupak | Viña Salceda | Crianza & Verdejo gift set |
| Canti Prosecco Millesimato | null | Canti Prosecco Millesimato |
| Hartevelt en Glen Talloch | null | Hartevelt and Glen Talloch |
| PLUS Broccoli | PLUS | Broccoli |
| Online only: AH Bakkerijsnacks uit de diepvries | AH | Online only: Frozen bakery snacks |
