// src/lib/og-brand-card.tsx
// The site's own share card: the app icon and the wordmark on the dark green,
// with a soft glow behind them. Drawn in two shapes:
//
// - wide (1200×630), the og:image of the home page and every page without its
//   own (src/app/opengraph-image.tsx). The large previews on Discord, LinkedIn
//   and X show it whole, so its edges get two faint, oversized marks, kept
//   outside the middle square.
// - square (600×600), for WhatsApp only (src/app/og/whatsapp/route.tsx; the
//   middleware sends WhatsApp's requests for /opengraph-image there). WhatsApp
//   shrinks og:image to a thumbnail about 192 px wide and shows its middle
//   square: a wide image keeps only about 100 × 100 pixels of it, which looks
//   blurry, a square one all 192 × 192.
//
// Everything is read from local files, so it needs no database or network
// access. It draws no text, so it needs no fonts.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

export const OG_WHATSAPP_SIZE = { width: 600, height: 600 };

// The site's dark green (--color-brand-dark in src/app/globals.css), lighter
// behind the logo and darker towards the corners.
const BAR = "#0e5236";
const GLOW = `radial-gradient(circle at 50% 50%, #17704b 0%, ${BAR} 55%, #0a4029 100%)`;

// The wordmark's viewBox is 1167.8 × 169.8.
const WORDMARK_RATIO = 169.8 / 1167.8;

// public/brand/checkdebonus-mark.svg in white, drawn faint (opacity on the
// <img>: next/og ignores opacity inside the SVG).
const MARK = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><g fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round"><circle cx="217" cy="209" r="116" stroke-width="39"/><path d="M302 295 L372 365" stroke-width="39"/><path d="M171 264 L256 155" stroke-width="27"/></g><circle cx="178" cy="171" r="20" fill="#fff"/><circle cx="248" cy="248" r="20" fill="#fff"/></svg>`,
)}`;
const FAINT = { position: "absolute", opacity: 0.07 } as const;

const fromRoot = (...p: string[]) => join(process.cwd(), ...p);
const dataUri = (mime: string, buf: Buffer) => `data:${mime};base64,${buf.toString("base64")}`;

export async function brandCard(size: { width: number; height: number }) {
  const wide = size.width > size.height;
  // Icon and wordmark: the same size in the wide card's middle square
  // (630 px) as in the 600 px square, so both thumbnails look alike.
  const iconSize = wide ? 280 : 290;
  const wordmarkW = wide ? 540 : 520;
  const [icon, wordmark] = await Promise.all([
    readFile(fromRoot("public/brand/checkdebonus-icon-on-green.svg")),
    readFile(fromRoot("public/brand/checkdebonus-wordmark-reversed.svg")),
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
          justifyContent: "center",
          position: "relative",
          background: BAR,
          backgroundImage: GLOW,
        }}
      >
        {/* The faint marks, wide card only: bottom left and top right, partly off the card. */}
        {wide && (
          // eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by next/og
          <img src={MARK} width={620} height={620} alt="" style={{ ...FAINT, left: -250, top: 120 }} />
        )}
        {wide && (
          // eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by next/og
          <img src={MARK} width={620} height={620} alt="" style={{ ...FAINT, right: -230, top: -170 }} />
        )}

        {/* eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by next/og */}
        <img src={dataUri("image/svg+xml", icon)} width={iconSize} height={iconSize} alt="" />
        {/* eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by next/og */}
        <img
          src={dataUri("image/svg+xml", wordmark)}
          width={wordmarkW}
          height={Math.round(wordmarkW * WORDMARK_RATIO)}
          alt=""
          style={{ marginTop: 32 }}
        />
      </div>
    ),
    size,
  );
}
