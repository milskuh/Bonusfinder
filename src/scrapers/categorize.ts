// src/scrapers/categorize.ts
// Maps a scraped product (name + optional brand/section hints) onto our
// `Category` enum. Shared by every scraper so the taxonomy stays consistent
// across supermarkets.
//
// FROZEN (CATEGORIZATION_REDESIGN.md §6 step 7). These keyword rules are now only
// the offline fallback: a product reaches them when no manual pin, no
// single-category store label and no cached classifier result decides it (see
// decide.ts and redecide.ts). Don't add or change keywords to fix a product; fix it
// with a taxonomy row, a category definition or a manual pin (CATEGORIZATION.md,
// "Fixing a wrong category"). categorize.frozen.test.ts fails on any change here.
//
// The classifier is a small TIERED pipeline (highest-trust signal first):
//
//   Tier 0  source-trust   — when the caller passes the source's own section
//                            label (e.g. Gall = a liquor store, an AH "Drogisterij"
//                            section), trust it. A section a human filed the deal
//                            under beats any keyword guess.
//   Tier 1  non-food gate  — route general merchandise / personal care (frying
//                            pans, sunscreen, wipes) to their non-food bucket and
//                            short-circuit BEFORE the food rules, so a food stem
//                            buried in a product name ("koek" in "koekenpan") can't
//                            claim them.
//   Tier 2  food rules     — the ordered Dutch keyword rules. First match wins, so
//                            order encodes priority (VEGETARISCH before the animal
//                            buckets; ALCOHOL before SODA; …).
//   fallback OVERIG        — the catch-all when nothing matches.
//
// Matching is boundary-aware (see match.ts). Each keyword is a `Pattern`:
//   word("ui")            → whole token only ("rode ui", not "uitsmijter")
//   prefix("kip")         → Dutch-compound-friendly ("kip" → "kipfilet")
//   prefix("koek",[...])  → prefix minus known exceptions ("koek" but not "koekenpan")
//   phrase("gin tonic")   → multi-word / hyphenated substring on the whole name
//
// Rule of thumb: a bare `prefix` is only for genuine food stems that commonly form
// compounds (kip, rund, aardappel, appel…). Anything short and collision-prone
// (vis, ijs, ham, koek, water) is `word` or `prefix` + `except`.
import { Category } from "@prisma/client";
import { normalizeName, tokenize, patternMatches, word, prefix, phrase, type Pattern } from "./match";

// `unless`: the rule is skipped when any of these patterns matches, so the name
// falls through to the later rules. Use it when a rule's keyword doubles as a
// variant label elsewhere ("melk" is also the milk-chocolate flavour).
type Rule = { category: Category; patterns: readonly Pattern[]; unless?: readonly Pattern[] };

// Chocolate and other sweets. Shared by the EIEREN/ZUIVEL guards (a "melk" or
// "eitjes" in a sweet's name is a flavour or shape, not dairy or eggs) and by
// SNACKS_SNOEP, where these names land once the guards let them through.
const CONFECTIONERY: readonly Pattern[] = [
  // "reep" minus "reepjes" (meat/veg strips: "spekreepjes", "Slagers kwaliteit reepjes").
  prefix("chocola"), prefix("melkchocola"), prefix("puurchocola"), prefix("reep", ["reepjes"]), prefix("repen"),
  prefix("bonbon"), prefix("praline"), prefix("truffel"), prefix("paasei"),
  // Chocolate letters ("Verkade letters melk"). Whole words only, so "lettersoep" stays soup.
  word("letter"), word("letters"),
  // Chocolate brands that sell "melk" variants with no generic sweets word in the name.
  word("tonys"), prefix("chocolonely"), prefix("verkade"), prefix("milka"), prefix("droste"),
  phrase("cote dor"), prefix("lindt"), prefix("leonidas"), prefix("toblerone"), prefix("kitkat"),
  phrase("kit kat"), prefix("ferrero"), prefix("maltesers"),
];

// --- Tier 2: ordered food (and general) keyword rules -----------------------
// First rule with a matching pattern decides the category, so order is priority.
export const RULES: readonly Rule[] = [
  // Vegetarian / vegan FIRST: these deliberately imitate meat/fish ("vegetarische
  // kipstukjes", plant "tonijn"), so their names carry VLEES/VIS/GROENTE words.
  // Running first (with a deliberately TIGHT list) routes them here, not into the
  // animal buckets. Excluded on purpose: bare "plantaardig" (too broad).
  {
    category: Category.VEGETARISCH,
    patterns: [
      prefix("vegetarisch"), prefix("vegan"), prefix("veggie"), prefix("vleesvervang"), word("vega"),
      prefix("tofu"), prefix("tempeh"), prefix("seitan"), prefix("quorn"), prefix("falafel"),
      // NL substitute brands whose names carry no veg/vegan word.
      prefix("vivera"), phrase("garden gourmet"), prefix("beyond"), prefix("goodbite"), prefix("schouten"),
    ],
    // "vega" is a whole word ("Kips vega", "Go Vega!"), but also a Rioja label.
    unless: [phrase("familia vega")],
  },
  // Fish before meat, so "vissticks"/"tonijn" never fall into VLEES.
  {
    category: Category.VIS,
    patterns: [
      // "vis" is collision-prone ("Vision", "visite") → prefix minus those.
      // "visser" covers the Lidl "vissershoed"/"vissersstoeltje" (clothing, a chair).
      prefix("vis", ["vision", "visie", "visite", "viscose", "visagie", "visser"]),
      prefix("zalm"), prefix("tonijn"), prefix("haring"), prefix("makreel"), prefix("kabeljauw"),
      prefix("pangasius"), prefix("garnaal"), prefix("garnalen"), prefix("mossel"), prefix("scampi"),
      prefix("kibbeling"), prefix("lekkerbek"), prefix("sushi"), prefix("surimi"), prefix("paling"),
      prefix("forel"), prefix("schol"), prefix("pilchard"), prefix("ansjovis"), prefix("zeevruchten"),
      prefix("vissticks"), prefix("krab", ["krabpaal", "krabmeubel", "krabton"]), // cat scratching posts
    ],
  },
  // Meat / poultry.
  {
    category: Category.VLEES,
    patterns: [
      // "*worst"/"*karbonade" are SUFFIX compounds ("grillworst", "ribkarbonade")
      // → phrase (substring). "ham" is collision-prone → prefix minus "hamkas"
      // (the Hamka's snack) and "hamster" (a pet); "hamburger" still matches VLEES.
      prefix("vlees"), prefix("kip"), prefix("kipfilet"), prefix("gehakt"), phrase("worst"),
      prefix("rundvlees"), prefix("varkens"), prefix("varkensvlees"), prefix("biefstuk"),
      // "spekkoek" is an Indonesian layer cake, not bacon.
      prefix("schnitzel"), prefix("hamburger"), prefix("speklap"), prefix("spek", ["spekkoek"]), prefix("shoarma"),
      prefix("katenspek"), prefix("ontbijtspek"), prefix("jamon"), prefix("cervelaat"), prefix("wijncervelaat"),
      prefix("slager"), prefix("cabanossi"), // butcher-quality meat; GROENTE's "sla" used to claim it
      prefix("kalkoen"), prefix("saucijs"), prefix("saucijzen"), prefix("slavink"), prefix("gehaktbal"),
      prefix("spareribs"), prefix("bacon"), prefix("ham", ["hamkas", "hamster"]), prefix("beenham"),
      prefix("achterham"), phrase("salami"), phrase("cordon bleu"), prefix("runder"), prefix("lamsvlees"),
      prefix("drumstick"), prefix("kipdij"), prefix("kippenpoot"), phrase("karbonade"), prefix("buikspek"),
      prefix("chipolata"), prefix("kabanos"), prefix("chorizo"), word("pate"), prefix("hotdog"),
      phrase("pulled pork"), phrase("corned beef"),
    ],
  },
  // Alcohol-free versions (D1b) BEFORE alcohol, so "Heineken 0.0" isn't read as beer.
  // Low-alcohol ("alcoholarm") stays ALCOHOL.
  {
    category: Category.ALCOHOLVRIJ,
    patterns: [prefix("alcoholvrij"), phrase("0.0"), phrase("0,0")],
  },
  // Alcohol (beer, wine, spirits) BEFORE the soft drinks, so a mixer named
  // "Gin Tonic" / "Bombay Sapphire & Tonic" / "Hard Lemonade" resolves to ALCOHOL
  // even though it also carries the SODA words "tonic"/"lemonade". "gin" is a whole
  // word (never the prefix of "ginger ale"); a bare "tonic" with no alcohol
  // co-signal stays SODA below. Non-alcoholic 0.0 look-alikes are handled per-source
  // (see gall.ts / the Tier-0 source-trust rule).
  {
    category: Category.ALCOHOL,
    patterns: [
      // "*bier" is a suffix compound ("craftbier", "witbier", "bokbier") → phrase.
      // "wijn" minus the glassware/bottles/vine leaves; "*wijnen" is a suffix compound
      // ("eindejaarswijnen", "kerstwijnen") → phrase. "rum" minus the Rummo pasta brand.
      phrase("bier"), prefix("pils"), prefix("pilsener"), prefix("radler"),
      prefix("wijn", ["wijngla", "wijnfles", "wijnblad", "wijnrek", "wijnkoel"]), phrase("wijnen"),
      word("rose"), prefix("prosecco"), prefix("cava", ["caval"]), prefix("champagne"), prefix("mousserend"),
      prefix("wodka"), prefix("vodka"), prefix("whisky"), prefix("whiskey"), prefix("bourbon"),
      prefix("rum", ["rummo"]), prefix("likeur", ["likeurgla"]), word("gin"), prefix("jenever"), prefix("vieux"),
      prefix("cognac"), prefix("brandy"), prefix("vermout"), prefix("vermouth"), prefix("tequila"),
      prefix("sherry"), word("port"), prefix("aperitief"), prefix("gedistilleerd"),
      // Spirit/mixer phrases + brands that carry a soft-drink word but are alcohol.
      phrase("gin tonic"), phrase("hard lemonade"), phrase("hard seltzer"),
      phrase("bombay sapphire"), prefix("stelz"), prefix("bacardi"), prefix("jameson"),
    ],
  },
  // Soda / soft drinks, after ALCOHOL (above) and before the broader DRANKEN.
  {
    category: Category.SODA,
    patterns: [
      // "fanta" minus fantasy/fantasia/fantasie; "monster" minus the Monstera houseplant.
      prefix("cola"), phrase("coca-cola"), prefix("pepsi"), prefix("fanta", ["fantas"]), prefix("sprite"),
      prefix("7up"), phrase("seven up"), prefix("frisdrank"), prefix("sinas"), prefix("cassis"),
      prefix("tonic"), phrase("bitter lemon"), phrase("ginger ale"), prefix("energydrink"),
      phrase("energy drink"), phrase("red bull"), prefix("monster", ["monstera"]), phrase("aa drink"),
      prefix("dubbelfris"), phrase("royal club"), prefix("rivella"), prefix("sourcy"),
      phrase("spa fruit"), phrase("ice tea"), prefix("icetea"), prefix("lipton"), phrase("fuze tea"),
      prefix("limonade"), prefix("ranja"), prefix("siroop"),
    ],
  },
  // Coffee, before the generic DRANKEN so it gets its own bucket. AFTER ALCOHOL so
  // a coffee *liqueur* stays ALCOHOL. "koffie" (prefix) catches -bonen/-pads/-cups.
  {
    category: Category.KOFFIE,
    patterns: [
      prefix("koffie"), prefix("oploskoffie"), prefix("filterkoffie"), prefix("snelfilter"),
      prefix("espresso"), prefix("cappuccino"), prefix("lungo"), prefix("ristretto"),
      prefix("macchiato"), prefix("latte"), prefix("senseo"), prefix("nespresso"), prefix("nescafe"),
      phrase("dolce gusto"), prefix("segafredo"), prefix("barissimo"), prefix("kanis"),
      phrase("douwe egberts"),
    ],
  },
  // Other (non-alcoholic) drinks: juice, water, tea. "water" is a WHOLE WORD (kills
  // "waterborstel"/"waterwipes"/"waterkoker"); "spa" a whole word (kills "spaghetti").
  {
    category: Category.DRANKEN,
    patterns: [
      // "sap" minus Bombay Sapphire, the Sapinca elixirs, "piel de sapo" melon and a
      // toy "sapbar"; "jus" whole word (not "Just"); "thee" minus tea lights/glasses/pots.
      prefix("sap", ["sapphire", "sapinca", "sapo", "sapbar"]), word("jus"), prefix("juice"),
      prefix("smoothie"), word("water"), word("spa"), prefix("bronwater"),
      prefix("thee", ["theelicht", "theegla", "theepot"]), prefix("ijsthee"), prefix("drank", ["drankdispenser"]),
      prefix("eiwitshake"),
    ],
  },
  // Eggs before dairy, so "eieren" doesn't fall into ZUIVEL. WHOLE WORDS ONLY: a
  // bare prefix("ei") claimed every Dutch word starting with "ei" — "eigen" (AH Uit
  // Eigen Keuken), "eiwit" (protein bars), "eiken"/"Eichen" (brands), "Eindejaarswijnen",
  // even "After Eight". Egg compounds are mostly something else: "eierkoeken"/
  // "eierwafels" are bakery (BROOD_BANKET). Chocolate eggs ("Chocolade eitjes melk")
  // are sweets; the boter-kaas-en-eieren game is caught by the non-food gate.
  {
    category: Category.EIEREN,
    patterns: [
      word("ei"), word("eieren"), word("eitje"), word("eitjes"),
      prefix("scharrelei"), prefix("kippenei"), prefix("eierdoos"),
    ],
    unless: CONFECTIONERY,
  },
  // Cheese BEFORE dairy: ZUIVEL's prefix("room") otherwise claims "roomkaas" and
  // "roombrie" before KAAS ever sees them.
  {
    category: Category.KAAS,
    patterns: [
      // No bare "gouda" (the "Gouda's Glorie" sauce line); real Gouda carries
      // "kaas"/"belegen". No "goudse" either (it would swallow "Goudse stroopwafels").
      prefix("kaas"), prefix("kaasplak"), prefix("mozzarella"), prefix("brie"), prefix("camembert"),
      prefix("geraspte"), prefix("parmezaan"), prefix("feta"), prefix("roomkaas"), prefix("smeerkaas"),
      prefix("milner"), prefix("belegen"), prefix("strooikaas"), prefix("roombrie"), prefix("babybel"),
    ],
  },
  // Dairy (no eggs), in two steps. First the unambiguous dairy words, including
  // chocolate milk and chocolate desserts: Chocolademelk is a milk drink sold in the
  // dairy aisle (like Chocomel, already here), not a sweet.
  {
    category: Category.ZUIVEL,
    patterns: [
      // "vla" minus "vlaai" (bakery), "vlam*" (flames, tosti brand), "vlaams", "vlag";
      // Friesche Vlag is a dairy brand, so it gets its own phrase.
      prefix("yoghurt"), prefix("yoghurtdrink"), prefix("kwark", ["kwarktaart", "kwarkbol"]),
      prefix("vla", ["vlaai", "vlam", "vlaams", "vlag"]), phrase("friesche vlag"),
      prefix("room", ["roomijs", "roomboterappel", "roomboterkoek", "roombotercroissant", "roombotercake", "roomboterrozijn"]),
      prefix("slagroom", ["slagroomijs"]), prefix("boter", ["boterkoek", "boterwafel", "botergalet", "boterbiscuit"]),
      prefix("roomboter", ["roomboterappel", "roomboterkoek", "roombotercroissant", "roombotercake", "roomboterrozijn"]),
      prefix("margarine"),
      prefix("karnemelk"), prefix("chocomel"), prefix("fristi"), prefix("optimel"), prefix("danio"),
      prefix("kefir"), prefix("toetje"), prefix("pudding"),
      prefix("chocolademelk"), prefix("chocoladevla"), prefix("chocoladepudding"),
    ],
  },
  // Then plain "melk", unless the name is a sweet: "melk" is also the milk-chocolate
  // flavour ("Verkade letters melk", "Tony's ... Melk Popcorn Reep") and the
  // chocolate sprinkles flavour ("Hagelslag melk" → ONTBIJT).
  {
    category: Category.ZUIVEL,
    patterns: [prefix("melk", ["melkopschuimer"])], // a milk frother is an appliance
    unless: [...CONFECTIONERY, prefix("hagelslag")],
  },
  {
    category: Category.BROOD_BANKET,
    patterns: [
      // "*brood" is a suffix compound ("volkorenbrood", "tijgerbrood", "casinobrood")
      // → phrase, so the very common bread compounds don't fall through to OVERIG.
      // "gebak" minus "gebakken" (fried/baked anything: "gebakken uitjes").
      phrase("brood"), prefix("bolletjes"), prefix("croissant"), prefix("gebak", ["gebakken"]),
      prefix("taart"), prefix("cake"), prefix("koekje"), prefix("banket"), prefix("bakkerij"),
      prefix("pistolet"), prefix("beschuit"), prefix("crackers"), prefix("muffin"), prefix("donut"),
      prefix("appeltaart"), prefix("vlaai"), prefix("oliebol"),
      // Bakery compounds whose first part is a dairy/egg word that earlier rules used to claim.
      prefix("eierkoek"), prefix("eierwafel"), prefix("kwarktaart"), prefix("kwarkbol"),
      prefix("roomboterappel"), prefix("roomboterkoek"), prefix("roombotercroissant"),
      prefix("roombotercake"), prefix("roomboterrozijn"), prefix("boterkoek"), prefix("spekkoek"),
    ],
  },
  // Fruit before vegetables.
  {
    category: Category.FRUIT,
    patterns: [
      prefix("fruit"), prefix("appel"), prefix("banaan"), prefix("banane"), prefix("sinaasappel"),
      prefix("druiven"), prefix("druif"), prefix("aardbei"), prefix("aardbeien"), prefix("mango"),
      prefix("peer"), prefix("peren"), prefix("citroen"), prefix("meloen"), prefix("kiwi"),
      prefix("ananas"), prefix("perzik"), prefix("nectarine"), prefix("framboos"), prefix("frambozen"),
      prefix("bessen"), phrase("blauwe bes"), prefix("braam"), prefix("bramen"), prefix("pruim"),
      prefix("abrikoos"), prefix("kersen"), prefix("mandarijn"), prefix("clementine"),
      prefix("grapefruit"), prefix("avocado"),
    ],
  },
  {
    category: Category.GROENTE,
    patterns: [
      // "ui" (onion) is a WHOLE WORD: word-start wrongly hit "Uiltje"/"uitsmijter".
      // "*peen" is a suffix (bospeen/waspeen/winterpeen) → phrase. "sla" minus
      // "slager(s)" (butcher-quality meat), Slazenger (clothing), "slaap"/"slapen".
      prefix("groente"), prefix("aardappel"), prefix("tomaat"), prefix("komkommer"),
      prefix("sla", ["slag", "slaz", "slaap", "slap", "slab", "slacentrifuge"]),
      prefix("ijsbergsla"), prefix("ijsberg"), prefix("kropsla"), prefix("salade"), prefix("paprika"),
      word("ui"), prefix("uien"), prefix("wortel"), prefix("broccoli"), prefix("champignon"),
      prefix("spinazie"), prefix("courgette"), prefix("bloemkool"), prefix("prei"), prefix("boon"),
      prefix("bonen"), prefix("sperzieboon"), prefix("erwt"), prefix("andijvie"), prefix("witlof"),
      prefix("rucola"), prefix("radijs"), prefix("asperge"), prefix("knoflook"), prefix("pompoen"),
      prefix("biet"), prefix("spruit"), prefix("spitskool"), prefix("snackgroente"),
      prefix("snackgroenten"), prefix("rauwkost"), phrase("peen"),
    ],
  },
  {
    category: Category.ONTBIJT,
    patterns: [
      prefix("ontbijt"), prefix("muesli"), prefix("cornflakes"), prefix("cruesli"), prefix("hagelslag"),
      prefix("pindakaas"), prefix("jam", ["jameson", "james", "jamon"]), prefix("havermout"), prefix("brinta"), prefix("ontbijtkoek"),
      prefix("vlokken"), prefix("granola"),
    ],
  },
  {
    category: Category.DIEPVRIES,
    patterns: [
      prefix("diepvries"), prefix("pizza", ["pizzawagen"]),
      prefix("ijs", ["ijscrusher", "ijsmaker", "ijsmachine", "ijskrabber", "ijspegel", "ijskristal", "ijslands"]),
      prefix("roomijs"), prefix("slagroomijs"), prefix("magnum"), phrase("ben & jerry"), prefix("frites"), prefix("friet"),
      prefix("diepvriespizza"), prefix("loempia"),
    ],
  },
  {
    category: Category.SNACKS_SNOEP,
    patterns: [
      // "koek" is collision-prone → prefix minus the "koekenpan" frying pan.
      ...CONFECTIONERY,
      prefix("chips"), prefix("zoutjes"), prefix("noten"), prefix("borrelnoot"), prefix("snoep"),
      prefix("koek", ["koekenpan", "koekpan"]),
      prefix("biscuit"), prefix("drop"), prefix("winegum"), prefix("pinda"), prefix("popcorn"),
      prefix("toffee"), phrase("m&m"), prefix("snickers"), prefix("haribo"), prefix("stroopwafel"),
      prefix("tuc"), prefix("cracker"), prefix("oreo"),
      // Well-known crisp/snack brands whose names carry no generic snack word.
      prefix("cheetos"), prefix("wokkels"), prefix("bugles"), prefix("hamka"), prefix("doritos"),
      prefix("lays"), prefix("pringles"), prefix("nibbits"),
      // Candy brand (was HUISDIER via "kat"); protein bars and butter biscuits whose
      // first part ("eiwit", "boter") used to send them to EIEREN / ZUIVEL.
      prefix("katja"), prefix("eiwitreep"), prefix("eiwitrepen"),
      prefix("boterwafel"), prefix("botergalet"), prefix("boterbiscuit"),
    ],
  },
  {
    category: Category.DROGISTERIJ,
    patterns: [
      prefix("tandpasta"), prefix("shampoo"), prefix("douchegel"), prefix("deodorant"), prefix("zeep"),
      prefix("creme"), prefix("bodylotion"), prefix("scheer"), prefix("tandenborstel"),
      prefix("maandverband"), prefix("tampon"), prefix("verzorging"), prefix("vitamine"),
      prefix("paracetamol"), prefix("pleister"), prefix("mondwater"), prefix("dove"),
    ],
  },
  {
    category: Category.HUISHOUDEN,
    patterns: [
      prefix("wasmiddel"), prefix("wasverzachter"), prefix("afwasmiddel"), prefix("vaatwas"),
      prefix("schoonmaak"), prefix("allesreiniger"), prefix("toiletpapier"), prefix("keukenrol"),
      prefix("vuilniszak"), prefix("aluminiumfolie"), phrase("wc-papier"), prefix("luchtverfrisser"),
      prefix("afwas"), prefix("glansspoel"), prefix("wasgel"),
      // Pest control (non-food): "insect" covers insecten/-spray/-verdelger.
      prefix("insect"), prefix("muggen"), prefix("mieren"), prefix("wespen"), prefix("ongedierte"),
    ],
  },
  {
    category: Category.BABY_KIND,
    patterns: [
      prefix("luier"), prefix("baby"), prefix("babyvoeding"), prefix("billendoekjes"), prefix("olvarit"),
      prefix("nutrilon"), prefix("zwitsal"), prefix("pampers"), prefix("kinder"), prefix("flesvoeding"),
    ],
  },
  {
    category: Category.HUISDIER,
    patterns: [
      // "kat" is a whole word or the "katten*" compounds: a bare prefix hit Katja
      // (candy), katenspek (meat), katoen (cotton) and katjang (peanut sauce).
      prefix("hondenvoer"), prefix("kattenvoer"), prefix("hond"), word("kat"), prefix("katten"), prefix("dierenvoer"),
      prefix("whiskas"), prefix("felix"), prefix("pedigree"), prefix("kattenbak"), prefix("brokjes"),
      prefix("huisdier"), prefix("frolic"),
    ],
  },
  // Pasta / rice / world cuisine, before the HOUDBAAR catch-all.
  {
    category: Category.PASTA_RIJST,
    patterns: [
      prefix("pasta"), prefix("spaghetti"), prefix("penne", ["pennen"]), prefix("macaroni"), prefix("lasagne"),
      prefix("tagliatelle"), prefix("fusilli"), prefix("rijst", ["rijstkoker"]), prefix("risotto"), prefix("noedels"),
      prefix("noodles"), prefix("mie"), prefix("bami"), prefix("nasi"), prefix("couscous"),
      prefix("quinoa"), prefix("wereldkeuken"), prefix("wrap"), prefix("wraps"), prefix("tortilla"),
      prefix("taco"),
    ],
  },
  {
    category: Category.HOUDBAAR,
    patterns: [
      // "*saus"/"*soep"/"*olie" are suffix compounds ("barbecuesaus", "tomatensoep",
      // "olijfolie") → phrase. Earlier rules still win ("kippensoep" → VLEES); the
      // "oliebol" pastry is caught by BROOD_BANKET before "olie" is seen.
      phrase("saus"), phrase("soep"), prefix("conserven"), phrase("olie"), prefix("azijn"),
      // "suiker" minus "suikervrij(e)" (sugar-free sweets/drinks); "pot" minus potted
      // plants and potting soil ("potroos", "potmaat", "potgrond") and "potato".
      prefix("kruiden"), prefix("bouillon"), prefix("meel"), prefix("suiker", ["suikervrij"]), prefix("ketchup"),
      prefix("mayonaise"), prefix("curry"), prefix("blik"),
      prefix("pot", ["potmaat", "potroos", "potgrond", "potchrysant", "potplant", "potato", "potlood"]),
    ],
  },
];

// --- Tier 1: non-food gate (runs BEFORE the food rules) ---------------------
// General merchandise / personal care, matched with SPECIFIC compound tokens
// (`koekenpan`, not bare `pan`) so a food name can't over-match. Every token here
// is justified by a fixture row (categorize.fixtures.ts). Frozen: see the header.
export const NON_FOOD_RULES: readonly Rule[] = [
  {
    category: Category.BABY_KIND,
    patterns: [word("waterwipes"), word("wipes"), word("billendoekjes"), word("luiers")],
  },
  {
    category: Category.DROGISTERIJ,
    patterns: [
      word("zonbescherming"), word("zonnebrand"), word("zonnecreme"), word("aftersun"),
      word("biodermal"), phrase("vision zonbescherming"),
    ],
  },
  // Kitchenware, tools, toys and games: no category of their own, so OVERIG (D2:
  // Huishouden holds consumables only) — but stop here, before the food words in
  // their names ("koek" in "koekenpan", "boter-kaas-en-eieren") are read as groceries.
  {
    category: Category.OVERIG,
    patterns: [
      word("koekenpan"), word("steelpan"), word("borstel"), word("waterborstel"), word("spanband"),
      word("crusher"), word("ijscrusher"), word("slushymaker"), word("telescopisch"),
      word("telescopische"),
      phrase("boter-kaas-en-eieren"), word("speelgoed"), prefix("eiersorteerspel"),
    ],
  },
];

// --- Tier 0: source-trust ----------------------------------------------------
// Map a supermarket's own section/aisle label straight to a Category. A section a
// human filed the deal under is a stronger signal than a keyword guess, so it runs
// first when the caller threads it through. Keyed by the raw label as the source
// spells it; extend per source.
const SECTION_MAP: Record<string, Category> = {
  // Non-food aisles (AH / DekaMarkt spellings) — the classes keywords miss most.
  Drogisterij: Category.DROGISTERIJ,
  Huishouden: Category.HUISHOUDEN,
  "Baby en kind": Category.BABY_KIND,
  "Baby & kind": Category.BABY_KIND,
  Huisdier: Category.HUISDIER,
};

/**
 * Highest-trust tier: resolve from the source's own signal, or null to fall
 * through to the keyword tiers.
 *  - Gall & Gall is a liquor store: default everything to ALCOHOL unless the name
 *    clearly says it's an alcohol-free variant (then let the food rules pick SODA).
 *  - Any source may pass a `section` label we recognise (SECTION_MAP).
 */
function sourceTrust(
  nameNorm: string,
  opts: { source?: string | null; section?: string | null },
): Category | null {
  const section = opts.section?.trim();
  if (section && section in SECTION_MAP) return SECTION_MAP[section];

  if (opts.source === "gall") {
    const alcoholFree = /alcoholvrij|alcoholarm|\b0[.,]0\s*%?\b/.test(nameNorm);
    if (!alcoholFree) return Category.ALCOHOL;
  }
  return null;
}

/** First rule in `rules` with a matching pattern, or null. */
function classify(tokens: readonly string[], nameNorm: string, rules: readonly Rule[]): Category | null {
  for (const { category, patterns, unless } of rules) {
    if (unless?.some((p) => patternMatches(p, tokens, nameNorm))) continue;
    for (const p of patterns) {
      if (patternMatches(p, tokens, nameNorm)) return category;
    }
  }
  return null;
}

/** Keep only the rules for categories in `allowed` (all rules when null). */
function within(rules: readonly Rule[], allowed: readonly Category[] | null | undefined): readonly Rule[] {
  return allowed ? rules.filter((r) => allowed.includes(r.category)) : rules;
}

/** Run the non-food gate then the food rules over one text, limited to `allowed`. */
function classifyTiered(text: string, allowed?: readonly Category[] | null): Category | null {
  const nameNorm = normalizeName(text);
  const tokens = tokenize(text);
  return (
    classify(tokens, nameNorm, within(NON_FOOD_RULES, allowed)) ??
    classify(tokens, nameNorm, within(RULES, allowed))
  );
}

/**
 * Options a caller may thread through to the classifier. Everything is optional so
 * existing callers — `categorize(name)` / `categorize(name, hints)` — keep working.
 */
export interface CategorizeOptions {
  /** The scraper slug, e.g. "gall", enabling per-source trust rules. */
  source?: string | null;
  /** The source's own section/aisle label for this product, if it carries one. */
  section?: string | null;
  /**
   * The categories the store's label allows (taxonomy.ts). Rules for any other
   * category are skipped, so a keyword can't move a product out of its aisle.
   */
  allowed?: readonly Category[] | null;
}

/**
 * The keyword result, or null when no rule (within `opts.allowed`) matches.
 * Precedence: source-trust (§Tier 0) → non-food gate + food rules on the NAME →
 * the same on name + hints.
 *
 * The product NAME is authoritative: if it carries any keyword we classify on it
 * alone, so a broad hint (a brand like "Uiltje", a marketing subtitle mentioning
 * "groente") can't drag a product into the wrong bucket. Only when the name is
 * inconclusive do we fold in the source's hints (brand / pack size / section).
 */
export function categorizeWithin(
  name: string,
  hints: (string | null | undefined)[] = [],
  opts: CategorizeOptions = {},
): Category | null {
  const allowed = opts.allowed ?? null;
  // Tier 0: the source's own signal wins when the caller provides it.
  const bySource = sourceTrust(normalizeName(name), opts);
  if (bySource != null && (!allowed || allowed.includes(bySource))) return bySource;

  // Tiers 1–2 on the NAME alone (name-first), then on name + hints.
  return (
    classifyTiered(name, allowed) ??
    classifyTiered([name, ...hints].filter(Boolean).join(" "), allowed)
  );
}

/**
 * Best-effort category for a scraped product: `categorizeWithin`, falling back to
 * OVERIG (the catch-all) rather than HOUDBAAR, which is a real pantry category
 * reached via its own keywords.
 */
export function categorize(
  name: string,
  hints: (string | null | undefined)[] = [],
  opts: CategorizeOptions = {},
): Category {
  return categorizeWithin(name, hints, opts) ?? Category.OVERIG;
}
