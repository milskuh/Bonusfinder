// Share image for the home page and every page without its own (/aanbiedingen,
// /privacy). Store and category pages have theirs in [slug]/ (the plain green
// one from src/lib/og-image.tsx).
//
// Everything is centred on the site's dark green: the app icon and the
// wordmark, a short heading and the row of store tiles. All of it fits in the
// middle square (x 285-915) on purpose: WhatsApp often shows a link with a
// small square thumbnail cut from the centre of og:image, and at that size
// only a big mark and a short word stay readable. That's also why the heading
// is short and the tiles are small. The large preview (Discord, LinkedIn, X)
// shows the whole card.
//
// Everything is read from local files, so it needs no database or network
// access. next/og can't read WOFF2 or variable fonts, so src/fonts/og holds
// static TTF instances of Google Sans Flex; next.config.ts ships them with
// this route.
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

// The wordmark's viewBox is 1167.8 × 169.8.
const WORDMARK_W = 560;
const WORDMARK_H = Math.round((WORDMARK_W * 169.8) / 1167.8);

const fromRoot = (...p: string[]) => join(process.cwd(), ...p);
const dataUri = (mime: string, buf: Buffer) => `data:${mime};base64,${buf.toString("base64")}`;

export default async function Image() {
  const [regular, semibold, icon, wordmark, ...tiles] = await Promise.all([
    readFile(fromRoot("src/fonts/og/google-sans-flex-400.ttf")),
    readFile(fromRoot("src/fonts/og/google-sans-flex-600.ttf")),
    readFile(fromRoot("public/brand/checkdebonus-icon-on-green.svg")),
    readFile(fromRoot("public/brand/checkdebonus-wordmark-reversed.svg")),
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
          alignItems: "center",
          justifyContent: "space-between",
          padding: "60px 0 58px",
          background: BAR,
          color: "#fff",
          fontFamily: "Google Sans Flex",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by next/og */}
          <img src={dataUri("image/svg+xml", icon)} width={176} height={176} alt="" />
          {/* eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by next/og */}
          <img
            src={dataUri("image/svg+xml", wordmark)}
            width={WORDMARK_W}
            height={WORDMARK_H}
            alt=""
            style={{ marginTop: 26 }}
          />
          <span style={{ marginTop: 22, fontSize: 36, fontWeight: 400, color: "rgba(255,255,255,0.78)" }}>
            Alle aanbiedingen van deze week
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {tiles
            .filter((t): t is NonNullable<typeof t> => t !== null)
            .map((t, i) => (
              // eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by next/og
              <img key={i} src={dataUri("image/png", t)} width={56} height={56} alt="" style={{ borderRadius: 14 }} />
            ))}
        </div>
      </div>
    ),
    {
      ...OG_SIZE,
      fonts: [
        { name: "Google Sans Flex", data: regular, weight: 400, style: "normal" },
        { name: "Google Sans Flex", data: semibold, weight: 600, style: "normal" },
      ],
    },
  );
}
