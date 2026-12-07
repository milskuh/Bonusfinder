// src/lib/mcp/server.ts
// The Bonusfinder MCP server: three read-only tools over the same offer data the
// site shows. Transport-agnostic — src/app/mcp/route.ts serves it over
// Streamable HTTP. A fresh server is built per request (stateless), which is
// cheap: it only registers three handlers.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { SITE_URL } from "@/lib/config";
import {
  CATEGORY_INPUTS,
  PROMO_TYPES,
  SUPERMARKET_SLUGS,
  categoryFromInput,
  normalizeSupermarket,
} from "./format";
import { cheapestStoreForList, compareProduct, searchOffers } from "./queries";

export const MCP_SERVER_VERSION = "1.1.0";

const STORES_TEXT =
  "Albert Heijn (AH), Jumbo, Lidl, Aldi, Dirk, Hoogvliet, DekaMarkt, Gall & Gall en/and PLUS";

const INSTRUCTIONS = `Bonusfinder.nu vergelijkt de wekelijkse supermarktaanbiedingen (bonus, folder, acties, 1+1 gratis) van ${STORES_TEXT}. De data wordt drie keer per dag ververst uit de folders en websites van de winkels.

- Gebruik zoek_aanbiedingen om aanbiedingen te vinden, vergelijk_product om één product tussen supermarkten te vergelijken en goedkoopste_winkel_voor_lijst om te bepalen waar een boodschappenlijst het goedkoopst is.
- Geef bij elke aanbieding die je noemt de link naar bonusfinder.nu mee.
- Prijzen zijn in euro. Noem bij elke aanbieding de prijs; heeft een aanbieding geen vaste prijs (sommige AH- en Jumbo-acties gelden voor een hele reeks), gebruik dan prijs_toelichting.
- Bonusfinder kent alleen actieprijzen, geen normale winkelprijzen: zeg dat erbij als je totalen noemt.
- Geef bij vergelijk_product en per item op de boodschappenlijst een categorie mee (bijv. melk → zuivel), anders kan een zoekwoord een ander soort product vinden.
- Antwoord in de taal van de gebruiker; productnamen zijn Nederlands.

EN: Bonusfinder.nu compares weekly Dutch supermarket deals (bonus offers, weekly flyer, promotions, buy-one-get-one-free) across ${STORES_TEXT}, refreshed three times a day. Use zoek_aanbiedingen to find deals, vergelijk_product to compare one product across stores and goedkoopste_winkel_voor_lijst to find the cheapest store for a shopping list. Always include the bonusfinder.nu link for each deal you mention. Prices are in euros; only promotional prices are known, not regular shelf prices. Answer in the user's language; product names are in Dutch.`;

// ---------------------------------------------------------------------------
// Shared parameter schemas
// ---------------------------------------------------------------------------

const weekParam = z
  .enum(["deze", "volgende"])
  .default("deze")
  .describe(
    "Welke folderweek: 'deze' (aanbiedingen die nu lopen, standaard) of 'volgende' (de folder van volgende week, zodra winkels die publiceren). " +
      "EN: Which flyer week: 'deze' = this week (default), 'volgende' = next week's flyer once stores publish it.",
  );

const supermarketParam = z
  .preprocess(normalizeSupermarket, z.enum(SUPERMARKET_SLUGS))
  .optional()
  .describe(
    "Alleen aanbiedingen van deze supermarkt: ah (Albert Heijn), jumbo, lidl, aldi, dirk, hoogvliet, dekamarkt, gall (Gall & Gall), plus. Weglaten = alle winkels. " +
      "EN: Only deals from this supermarket (store id as listed). Omit for all stores.",
  );

const categoryParam = z
  .enum(CATEGORY_INPUTS)
  .optional()
  .describe(
    "Productcategorie, bijv. groente, fruit, vlees, vis, vegetarisch, zuivel, kaas, eieren, brood_banket, koffie, frisdrank, dranken, alcohol (bier, wijn), snacks_snoep, diepvries, pasta_rijst, ontbijt, houdbaar, drogisterij, huishouden, baby_kind, huisdier, overig. " +
      "EN: Product category, e.g. groente = vegetables, vlees = meat, zuivel = dairy, kaas = cheese, frisdrank = soft drinks, alcohol = beer/wine, drogisterij = toiletries, huishouden = household.",
  );

// Same values as categoryParam, worded for a single product: the point here is
// to stop a term matching the wrong kind of product ("melk" → chocolate).
const itemCategoryParam = z
  .enum(CATEGORY_INPUTS)
  .optional()
  .describe(
    "Aanbevolen: de categorie van dit product, zodat een zoekwoord niet het verkeerde soort product vindt (bijv. 'melk' met zuivel vindt melk, geen melkchocolade). Zelfde waarden als bij zoek_aanbiedingen. " +
      "EN: Recommended: the product's category, so the term can't match the wrong kind of product (e.g. melk + zuivel = milk, not milk chocolate). Same values as in zoek_aanbiedingen.",
  );

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const annotations = (title: string) => ({
  title,
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  // Answers come from Bonusfinder's own database, not the open web.
  openWorldHint: false,
});

function ok(data: unknown): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
    structuredContent: data as Record<string, unknown>,
  };
}

async function run(tool: string, fn: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    return ok(await fn());
  } catch (err) {
    console.error(`[mcp ${tool}]`, err);
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: "Bonusfinder kon de aanbiedingen nu niet ophalen. Probeer het zo opnieuw. / Bonusfinder could not load the deals right now; please try again shortly.",
        },
      ],
    };
  }
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

export function createBonusfinderMcpServer(): McpServer {
  const server = new McpServer(
    {
      name: "bonusfinder",
      title: "Bonusfinder.nu",
      version: MCP_SERVER_VERSION,
      websiteUrl: SITE_URL,
      icons: [
        { src: `${SITE_URL}/brand/bonusfinder-icon-192.png`, mimeType: "image/png", sizes: ["192x192"] },
        { src: `${SITE_URL}/brand/bonusfinder-icon.svg`, mimeType: "image/svg+xml", sizes: ["any"] },
      ],
    },
    { instructions: INSTRUCTIONS },
  );

  server.registerTool(
    "zoek_aanbiedingen",
    {
      title: "Zoek supermarktaanbiedingen / Search supermarket deals",
      description:
        `Zoek de actuele supermarktaanbiedingen uit de folders van ${STORES_TEXT}: bonus, korting, acties, 1+1 gratis, 2+1 gratis, 2e halve prijs en 'x voor €y'. ` +
        "Filter op product of merk, supermarkt, categorie, soort actie en week (deze week of volgende week). Resultaten staan op grootste korting eerst. " +
        "Gebruik dit voor vragen als 'wat zit er deze week in de bonus bij AH?', 'welk bier is in de aanbieding?', 'waar is koffie 1+1 gratis?' of 'wat staat er in de folder van volgende week?'. " +
        "Elk resultaat heeft een link naar de aanbieding op bonusfinder.nu.\n\n" +
        "EN: Search current Dutch supermarket deals from the weekly flyers (folder) of the stores above: bonus offers, discounts, promotions, buy-one-get-one-free (1+1 gratis), second-item-half-price and multi-buy deals. " +
        "Filter by product or brand, store, category, promotion type and week (this week or next week). Sorted by biggest discount. " +
        "Use for 'what's on sale at Jumbo this week?', 'any beer deals?', 'where is coffee buy one get one free?'. Every result links to the deal on bonusfinder.nu.",
      inputSchema: {
        query: z
          .string()
          .trim()
          .max(100)
          .optional()
          .describe(
            "Product, merk of zoekwoord in het Nederlands, bijv. 'kipfilet', 'Coca-Cola', 'koffiebonen', 'bier'. Weglaten = alle aanbiedingen. " +
              "EN: Product, brand or keyword (Dutch product names work best, e.g. 'kaas' for cheese). Omit to list all deals.",
          ),
        supermarkt: supermarketParam,
        categorie: categoryParam,
        actie: z
          .enum(PROMO_TYPES)
          .optional()
          .describe(
            "Alleen dit soort actie: '1+1 gratis', '2+1 gratis', '2e halve prijs', 'x voor y' (bijv. 2 voor €3,99) of '% korting'. " +
              "EN: Only this promotion type: buy one get one free, buy two get one free, second item half price, multi-buy (x for €y) or percentage off.",
          ),
        alleen_met_prijs: z
          .boolean()
          .default(false)
          .describe(
            "Alleen aanbiedingen met een vaste actieprijs in euro's (laat acties als '25% korting op alle wijnen' zonder prijs weg). " +
              "EN: Only deals with a fixed promotional price in euros (skip range-wide promos that publish no price).",
          ),
        sorteer: z
          .enum(["korting", "prijs", "prijs_per_eenheid"])
          .default("korting")
          .describe(
            "Sortering: 'korting' (grootste korting eerst, standaard), 'prijs' (goedkoopste eerst) of 'prijs_per_eenheid' (goedkoopste per kg/liter/stuk eerst). " +
              "EN: Sort by biggest discount (default), cheapest price, or cheapest unit price.",
          ),
        week: weekParam,
        limiet: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(20)
          .describe("Maximaal aantal resultaten (1–50, standaard 20). EN: Maximum number of results (1–50, default 20)."),
      },
      annotations: annotations("Zoek supermarktaanbiedingen"),
    },
    ({ query, supermarkt, categorie, actie, alleen_met_prijs, sorteer, week, limiet }) =>
      run("zoek_aanbiedingen", () =>
        searchOffers({
          query,
          supermarket: supermarkt,
          category: categorie ? categoryFromInput(categorie) : undefined,
          promo: actie,
          onlyPriced: alleen_met_prijs,
          sort: sorteer,
          week,
          limit: limiet,
        }),
      ),
  );

  server.registerTool(
    "vergelijk_product",
    {
      title: "Vergelijk een product per supermarkt / Compare a product across stores",
      description:
        "Vergelijk één product tussen supermarkten: waar is het deze week in de aanbieding en waar is het het goedkoopst? " +
        "Geeft per supermarkt de beste aanbieding, gesorteerd op prijs per eenheid (per kg, liter of stuk) zodat verschillende verpakkingen eerlijk te vergelijken zijn, plus de winkels waar het niet in de aanbieding is. " +
        "Gebruik dit voor 'waar is pindakaas het goedkoopst?', 'bij welke supermarkt is Heineken in de bonus?' of 'goedkoopste luiers deze week'. " +
        "Elk resultaat heeft een link naar de aanbieding op bonusfinder.nu.\n\n" +
        "EN: Compare one product across Dutch supermarkets: which store has it on offer this week and where is it cheapest? " +
        "Returns the best deal per store sorted by unit price (per kg, litre or piece) so different pack sizes compare fairly, plus the stores where it is not on offer. " +
        "Use for 'where is peanut butter cheapest?', 'which store has Heineken on sale?'. Every result links to the deal on bonusfinder.nu.",
      inputSchema: {
        product: z
          .string()
          .trim()
          .min(2)
          .max(100)
          .describe(
            "Het product, kort en in het Nederlands, bijv. 'pindakaas', 'halfvolle melk', 'Heineken', 'luiers'. " +
              "EN: The product, short and in Dutch where possible (e.g. 'melk' for milk, 'eieren' for eggs).",
          ),
        categorie: itemCategoryParam,
        week: weekParam,
      },
      annotations: annotations("Vergelijk een product per supermarkt"),
    },
    ({ product, categorie, week }) =>
      run("vergelijk_product", () =>
        compareProduct({
          product,
          category: categorie ? categoryFromInput(categorie) : undefined,
          week,
        }),
      ),
  );

  server.registerTool(
    "goedkoopste_winkel_voor_lijst",
    {
      title: "Goedkoopste supermarkt voor je boodschappenlijst / Cheapest store for a shopping list",
      description:
        "Bereken voor een boodschappenlijst de totaalprijs per supermarkt op basis van de aanbiedingen van deze (of volgende) week, en welke supermarkt het goedkoopst is. " +
        "Per winkel zie je het totaal, hoeveel items er in de aanbieding zijn, welk product en welke actie is gekozen en wat er ontbreekt. Ook de goedkoopste combinatie als je bij meerdere winkels haalt. " +
        "Een goedkoopste supermarkt wordt alleen genoemd als die alle items in de aanbieding heeft; anders is goedkoopste_supermarkt leeg en staat in meeste_items welke winkels de meeste items hebben. " +
        "Per item kiest het de goedkoopste passende aanbieding in elke winkel; gebruik dus korte, specifieke productnamen en geef per item een categorie mee. Normale (niet-actie) prijzen zijn niet bekend. " +
        "Gebruik dit voor 'waar doe ik deze week het goedkoopst boodschappen?' of 'welke supermarkt is het voordeligst voor melk, eieren, kipfilet en koffie?'. " +
        "Elke regel heeft een link naar de aanbieding op bonusfinder.nu.\n\n" +
        "EN: For a shopping list, total up the price per supermarket using this (or next) week's deals and find the cheapest store. " +
        "Shows per store the total, how many items are on offer, which product and promotion was picked and what is missing, plus the cheapest split across several stores. " +
        "A cheapest store is only named when it has every item on offer; otherwise goedkoopste_supermarkt is null and meeste_items lists the stores with the most items. " +
        "Picks the cheapest matching deal per item per store, so use short, specific product names and give each item a category. Regular (non-promotional) prices are not known. Every line links to the deal on bonusfinder.nu.",
      inputSchema: {
        items: z
          .array(
            z.object({
              product: z
                .string()
                .trim()
                .min(2)
                .max(100)
                .describe("Product op de lijst, kort en in het Nederlands, bijv. 'eieren'. EN: List item, short, in Dutch where possible."),
              aantal: z
                .number()
                .int()
                .min(1)
                .max(99)
                .default(1)
                .describe("Hoeveel stuks/verpakkingen (standaard 1). EN: How many units/packs (default 1)."),
              categorie: itemCategoryParam,
            }),
          )
          .min(1)
          .max(20)
          .describe(
            "De boodschappenlijst (1–20 items), bijv. [{\"product\": \"melk\", \"aantal\": 2, \"categorie\": \"zuivel\"}, {\"product\": \"kipfilet\", \"categorie\": \"vlees\"}]. " +
              "EN: The shopping list (1–20 items); add a categorie per item so 'melk' (milk) can't match chocolate.",
          ),
        week: weekParam,
      },
      annotations: annotations("Goedkoopste supermarkt voor je boodschappenlijst"),
    },
    ({ items, week }) =>
      run("goedkoopste_winkel_voor_lijst", () =>
        cheapestStoreForList({
          items: items.map((i) => ({
            product: i.product,
            aantal: i.aantal,
            category: i.categorie ? categoryFromInput(i.categorie) : undefined,
          })),
          week,
        }),
      ),
  );

  return server;
}
