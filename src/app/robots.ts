import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/config";

// Served at /robots.txt (App Router file convention). Lets search engines crawl
// the site, keeps them out of the API and the MCP endpoint, and points them at
// the sitemap. The per-user and auth pages (/sign-in, /sign-up, /basket,
// /favorites) are NOT blocked here: they carry noindex (getIndexability,
// src/lib/indexability.ts), and Google can only see that tag on a page it may
// crawl. Blocked, they showed up as "Geblokkeerd door robots.txt" or "Geïndexeerd,
// maar geblokkeerd door robots.txt" in Search Console (GSC indexing task I4).
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      // /api/offers serves the offers a page loads after its first 24; a
      // renderer that may not fetch it sees only the server-rendered part. The
      // longer, more specific Allow wins over `Disallow: /api/`.
      allow: ["/", "/api/offers"],
      // /mcp is the machine endpoint for AI assistants, not a page.
      disallow: ["/api/", "/mcp"],
    },
    // No `host`: Host is not a valid robots.txt rule for Google; the canonical
    // host comes from the canonical tags and the www redirect.
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
