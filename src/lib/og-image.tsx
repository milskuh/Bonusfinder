// src/lib/og-image.tsx
// The share image (og:image, 1200×630) for a page type: the page's heading on
// the brand's colours, with the mark and the site name. Text only, so it needs
// no database or network access and renders the same everywhere.
import { ImageResponse } from "next/og";
import { APP_NAME } from "@/lib/config";

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_CONTENT_TYPE = "image/png";

const BRAND = "#147A50";

// public/brand/checkdebonus-mark.svg, in white for the green background.
const MARK = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><g fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round"><circle cx="217" cy="209" r="116" stroke-width="39"/><path d="M302 295 L372 365" stroke-width="39"/><path d="M171 264 L256 155" stroke-width="27"/></g><circle cx="178" cy="171" r="20" fill="#fff"/><circle cx="248" cy="248" r="20" fill="#fff"/></svg>`,
)}`;

export function ogImage({ title, subtitle }: { title: string; subtitle: string }) {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background: BRAND,
          color: "#fff",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by next/og */}
          <img src={MARK} width={72} height={72} alt="" />
          <span style={{ fontSize: 40, fontWeight: 700 }}>{APP_NAME}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <span style={{ fontSize: title.length > 40 ? 64 : 76, fontWeight: 700, lineHeight: 1.1 }}>{title}</span>
          <span style={{ fontSize: 34, opacity: 0.9 }}>{subtitle}</span>
        </div>
        <span style={{ fontSize: 28, opacity: 0.8 }}>checkdebonus.nl</span>
      </div>
    ),
    OG_SIZE,
  );
}
