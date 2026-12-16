import type { NextConfig } from "next";

// Baseline security headers applied to every response. CSP is intentionally
// omitted here: Clerk injects scripts/frames/connections from several origins, so
// a wrong CSP silently breaks auth. Add it later in report-only mode first, e.g.
// `Content-Security-Policy-Report-Only`, once the Clerk origins are pinned.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  // No `images.remotePatterns` on purpose: every next/image use renders a local
  // /brand/*.svg asset (unoptimized), and product/logo images use plain <img>
  // with an onError fallback — so nothing goes through the image optimizer. A
  // wildcard here would turn /_next/image into an open proxy for any host. If a
  // remote next/image is ever added, allowlist only that specific host below.
  // The Bespaargids posts are Markdown files read with node:fs
  // (src/lib/guides/content.ts). Their pages are built at build time, but the
  // sitemap and llms.txt revalidate on the server, so those functions need the
  // files deployed with them. Next's automatic tracing misses them for the
  // sitemap (checked in .next/server/app/sitemap.xml/route.js.nft.json).
  // The home share image (src/app/opengraph-image.tsx) reads its fonts, the
  // logo and the store tiles from disk, the tiles by computed paths.
  outputFileTracingIncludes: {
    "/sitemap.xml": ["./content/bespaargids/**/*"],
    "/llms.txt": ["./content/bespaargids/**/*"],
    "/app/opengraph-image{,/**}": [
      "./src/fonts/og/*.ttf",
      "./public/brand/checkdebonus-logo-on-green.svg",
      "./public/logos/tiles/*.png",
    ],
  },
  // The store and category pages moved from /aanbiedingen/<winkel> and
  // /aanbiedingen/categorie/<categorie> to /<winkel> and /<categorie>; the old
  // URLs are indexed, so they redirect permanently. Order matters: the category
  // rules must come before the store rule.
  async redirects() {
    return [
      // One host: www.bonusfinder.nu answered 200 with only a canonical pointing
      // at the bare domain. Redirect it permanently, keeping path and query.
      // Since the rebrand (December 2026) it goes straight to the new domain in
      // one hop; the other domain redirects are set in Vercel.
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.bonusfinder.nu" }],
        destination: "https://checkdebonus.nl/:path*",
        permanent: true,
      },
      { source: "/aanbiedingen/categorie/bier-wijn", destination: "/alcohol", permanent: true },
      { source: "/aanbiedingen/categorie/:categorie", destination: "/:categorie", permanent: true },
      { source: "/aanbiedingen/categorie", destination: "/aanbiedingen", permanent: true },
      { source: "/aanbiedingen/:winkel", destination: "/:winkel", permanent: true },
      // The old category slug, also when it arrives via the generic rule above
      // (seen on Vercel: /aanbiedingen/categorie/bier-wijn went to /bier-wijn).
      { source: "/bier-wijn", destination: "/alcohol", permanent: true },
      // The internal paths behind ?pagina=N (see rewrites) are not URLs of their
      // own: they redirect to the ?pagina URL. Redirects only see the URL as
      // requested, so the rewrite below does not loop back here.
      { source: "/:slug/pagina/:n(\\d+)", destination: "/:slug?pagina=:n", permanent: true },
      { source: "/:slug/:categorie/pagina/:n(\\d+)", destination: "/:slug/:categorie?pagina=:n", permanent: true },
    ];
  },
  // Later pages of a store/category page are /albert-heijn?pagina=2 to people
  // and crawlers, and /albert-heijn/pagina/2 inside the app, so each page is a
  // route of its own (ISR-cached; reading searchParams would render every
  // request). afterFiles: static routes such as /privacy keep their own page
  // for any ?pagina; only the dynamic store/category routes are rewritten.
  async rewrites() {
    return {
      beforeFiles: [],
      afterFiles: [
        {
          source: "/:slug",
          has: [{ type: "query", key: "pagina", value: "(?<n>\\d+)" }],
          destination: "/:slug/pagina/:n",
        },
        {
          source: "/:slug/:categorie",
          has: [{ type: "query", key: "pagina", value: "(?<n>\\d+)" }],
          destination: "/:slug/:categorie/pagina/:n",
        },
      ],
      fallback: [],
    };
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
