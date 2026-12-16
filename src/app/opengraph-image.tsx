// Share image for the home page and every page without its own (/aanbiedingen,
// /privacy). Store and category pages have theirs in [slug]/ (the plain green
// one from src/lib/og-image.tsx).
//
// This one is in the site's own look (redesign "G"): the dark green top bar
// with the white logo, the mint title band, the heading in Bricolage Grotesque,
// the subtitle in Google Sans Flex and a row of the store tiles. Everything is
// read from local files, so it needs no database or network access. next/og
// can't read WOFF2 or variable fonts, so src/fonts/og holds static TTF
// instances of both faces (Bricolage at weight 750 and opsz 48, as in the page
// title); next.config.ts ships them with this route.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og-image";
import { STORE_PAGES } from "@/lib/seo";
import { supermarketTile } from "@/lib/supermarkets";

export const alt = "Check de bonus: alle supermarktaanbiedingen van deze week op één plek";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

// The site's tokens (src/app/globals.css).
const BAR = "#0e5236"; // --color-brand-dark: the top bar
const BAND = "#e3f1e8"; // --band: the title band
const INK = "#14201a"; // --band-foreground
const MUTED = "#4a5650"; // --band-muted
const LINE = "rgba(20, 32, 26, 0.09)"; // --band-line

const fromRoot = (...p: string[]) => join(process.cwd(), ...p);
const dataUri = (mime: string, buf: Buffer) => `data:${mime};base64,${buf.toString("base64")}`;

export default async function Image() {
  const [display, regular, semibold, logo, ...tiles] = await Promise.all([
    readFile(fromRoot("src/fonts/og/bricolage-grotesque-750.ttf")),
    readFile(fromRoot("src/fonts/og/google-sans-flex-400.ttf")),
    readFile(fromRoot("src/fonts/og/google-sans-flex-600.ttf")),
    readFile(fromRoot("public/brand/checkdebonus-logo-on-green.svg")),
    // A store without a tile (or with a missing file) is left out of the row.
    ...STORE_PAGES.map((s) => {
      const path = supermarketTile(s.dbSlug);
      return path ? readFile(fromRoot("public", path)).catch(() => null) : null;
    }),
  ]);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          background: BAND,
          color: INK,
          fontFamily: "Google Sans Flex",
        }}
      >
        {/* The top bar, as on the site: the logo in its white "on green" version. */}
        <div
          style={{
            height: 112,
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 64px 0 54px",
            background: BAR,
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by next/og */}
          <img src={dataUri("image/svg+xml", logo)} width={378} height={70} alt="" />
          <span style={{ fontSize: 26, fontWeight: 600, color: "rgba(255,255,255,0.72)" }}>checkdebonus.nl</span>
        </div>

        {/* The title band, with the store tiles at the bottom. */}
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            padding: "44px 64px",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span
              style={{
                fontFamily: "Bricolage Grotesque",
                fontWeight: 700,
                fontSize: 76,
                lineHeight: 1.02,
                letterSpacing: "-3.42px", // -0.045em, as the page title
              }}
            >
              Alle supermarktaanbiedingen van deze week
            </span>
            <span style={{ marginTop: 22, fontSize: 30, lineHeight: 1.3, color: MUTED }}>
              Albert Heijn, Jumbo, Lidl, Aldi, Dirk, PLUS en meer op één plek
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 16, paddingTop: 28, borderTop: `2px solid ${LINE}` }}>
            {tiles
              .filter((t): t is NonNullable<typeof t> => t !== null)
              .map((t, i) => (
                // eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by next/og
                <img
                  key={i}
                  src={dataUri("image/png", t)}
                  width={76}
                  height={76}
                  alt=""
                  style={{ borderRadius: 19, boxShadow: "0 1px 2px rgba(20,32,26,0.08), 0 0 0 1px rgba(20,32,26,0.06)" }}
                />
              ))}
          </div>
        </div>
      </div>
    ),
    {
      ...OG_SIZE,
      fonts: [
        { name: "Bricolage Grotesque", data: display, weight: 700, style: "normal" },
        { name: "Google Sans Flex", data: regular, weight: 400, style: "normal" },
        { name: "Google Sans Flex", data: semibold, weight: 600, style: "normal" },
      ],
    },
  );
}
