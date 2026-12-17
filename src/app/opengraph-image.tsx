// Share image for the home page and every page without its own (/aanbiedingen,
// /privacy). Store and category pages have theirs in [slug]/ (the plain green
// one from src/lib/og-image.tsx).
//
// WhatsApp shows a link with a small square thumbnail cut from the middle of
// og:image (x 285-915 of 1200) and stores it at about 100 px. Only a big,
// simple shape stays sharp at that size, so that square holds just the app
// icon and the wordmark. The large preview (Discord, LinkedIn, X) shows the
// whole card, so the edges get a soft glow and two faint, oversized marks,
// both kept outside the square.
//
// Everything is read from local files, so it needs no database or network
// access. It draws no text, so it needs no fonts.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og-image";

export const alt = "Check de bonus: alle supermarktaanbiedingen van deze week op één plek";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

// The site's dark green (--color-brand-dark in src/app/globals.css), lighter
// behind the logo and darker towards the corners.
const BAR = "#0e5236";
const GLOW = `radial-gradient(circle at 50% 50%, #17704b 0%, ${BAR} 55%, #0a4029 100%)`;

// The wordmark's viewBox is 1167.8 × 169.8.
const WORDMARK_W = 540;
const WORDMARK_H = Math.round((WORDMARK_W * 169.8) / 1167.8);

// public/brand/checkdebonus-mark.svg in white, drawn faint (opacity on the
// <img>: next/og ignores opacity inside the SVG).
const MARK = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><g fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round"><circle cx="217" cy="209" r="116" stroke-width="39"/><path d="M302 295 L372 365" stroke-width="39"/><path d="M171 264 L256 155" stroke-width="27"/></g><circle cx="178" cy="171" r="20" fill="#fff"/><circle cx="248" cy="248" r="20" fill="#fff"/></svg>`,
)}`;
const FAINT = { position: "absolute", opacity: 0.07 } as const;

const fromRoot = (...p: string[]) => join(process.cwd(), ...p);
const dataUri = (mime: string, buf: Buffer) => `data:${mime};base64,${buf.toString("base64")}`;

export default async function Image() {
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
        {/* The faint marks: bottom left and top right, partly off the card. */}
        {/* eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by next/og */}
        <img src={MARK} width={620} height={620} alt="" style={{ ...FAINT, left: -250, top: 120 }} />
        {/* eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by next/og */}
        <img src={MARK} width={620} height={620} alt="" style={{ ...FAINT, right: -230, top: -170 }} />

        {/* eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by next/og */}
        <img src={dataUri("image/svg+xml", icon)} width={280} height={280} alt="" />
        {/* eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by next/og */}
        <img
          src={dataUri("image/svg+xml", wordmark)}
          width={WORDMARK_W}
          height={WORDMARK_H}
          alt=""
          style={{ marginTop: 32 }}
        />
      </div>
    ),
    OG_SIZE,
  );
}
