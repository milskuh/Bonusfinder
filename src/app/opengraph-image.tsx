// Share image for the home page and every page without its own (/aanbiedingen,
// /privacy). Store and category pages have theirs in [slug]/ (the plain green
// one from src/lib/og-image.tsx).
//
// WhatsApp shows a link with a small square thumbnail cut from the middle of
// og:image (x 285-915 of 1200) and stores it at about 100 px, so that square
// holds only what survives that: the app icon and the wordmark, large, on the
// site's dark green. The eight supermarket tiles sit on the left and right
// edges, outside the square, for the large preview (Discord, LinkedIn, X).
// Gall & Gall is a drinks shop and stays out, as everywhere we compare
// supermarkets.
//
// Everything is read from local files, so it needs no database or network
// access. It draws no text, so it needs no fonts either.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og-image";
import { STORE_PAGES, isSupermarket } from "@/lib/seo";
import { supermarketTile } from "@/lib/supermarkets";

export const alt = "Check de bonus: alle supermarktaanbiedingen van deze week op één plek";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

// The site's tokens (src/app/globals.css).
const BAR = "#0e5236"; // --color-brand-dark: the top bar

// The wordmark's viewBox is 1167.8 × 169.8.
const WORDMARK_W = 566;
const WORDMARK_H = Math.round((WORDMARK_W * 169.8) / 1167.8);
// The middle square WhatsApp crops to, and the edges beside it.
const SQUARE = 630;
const EDGE = (1200 - SQUARE) / 2;
const TILE = 84;

const fromRoot = (...p: string[]) => join(process.cwd(), ...p);
const dataUri = (mime: string, buf: Buffer) => `data:${mime};base64,${buf.toString("base64")}`;

/** Four tiles in a 2 × 2 grid, centred in one edge. */
function TileGrid({ tiles }: { tiles: Buffer[] }) {
  return (
    <div style={{ width: EDGE, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ width: TILE * 2 + 20, display: "flex", flexWrap: "wrap", gap: 20 }}>
        {tiles.map((t, i) => (
          // eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by next/og
          <img key={i} src={dataUri("image/png", t)} width={TILE} height={TILE} alt="" style={{ borderRadius: 21 }} />
        ))}
      </div>
    </div>
  );
}

export default async function Image() {
  const [icon, wordmark, ...read] = await Promise.all([
    readFile(fromRoot("public/brand/checkdebonus-icon-on-green.svg")),
    readFile(fromRoot("public/brand/checkdebonus-wordmark-reversed.svg")),
    // A store without a tile (or with a missing file) is left out.
    ...STORE_PAGES.filter(isSupermarket).map((s) => {
      const path = supermarketTile(s.dbSlug);
      return path ? readFile(fromRoot("public", path)).catch(() => null) : null;
    }),
  ]);
  const tiles = read.filter((t) => t !== null);
  const half = Math.ceil(tiles.length / 2);

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: BAR }}>
        <TileGrid tiles={tiles.slice(0, half)} />
        <div
          style={{
            width: SQUARE,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by next/og */}
          <img src={dataUri("image/svg+xml", icon)} width={290} height={290} alt="" />
          {/* eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by next/og */}
          <img
            src={dataUri("image/svg+xml", wordmark)}
            width={WORDMARK_W}
            height={WORDMARK_H}
            alt=""
            style={{ marginTop: 34 }}
          />
        </div>
        <TileGrid tiles={tiles.slice(half)} />
      </div>
    ),
    OG_SIZE,
  );
}
