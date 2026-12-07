// src/components/seo/json-ld.tsx
// Renders schema.org structured data. Product names come from scraped store
// pages, so `<` is escaped: a name containing "</script>" can't break out of the
// tag. A JSON-LD block is data, not script — browsers never execute it, so the
// CSP's script-src doesn't apply.
export function JsonLd({ data }: { data: Record<string, unknown> | Array<Record<string, unknown>> }) {
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}
