import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/config";

// Served at /robots.txt (App Router file convention). Lets search engines crawl
// the public offers feed while keeping API routes and per-user / auth pages out
// of the index, and points crawlers at the sitemap.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      // /api/offers serves the offers a page loads after its first 24; a
      // renderer that may not fetch it sees only the server-rendered part. The
      // longer, more specific Allow wins over `Disallow: /api/`.
      allow: ["/", "/api/offers"],
      // /mcp is the machine endpoint for AI assistants, not a page.
      disallow: ["/api/", "/mcp", "/sign-in", "/sign-up", "/basket", "/favorites"],
    },
    // No `host`: Host is not a valid robots.txt rule for Google; the canonical
    // host comes from the canonical tags and the www redirect.
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
