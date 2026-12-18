// src/app/api/products/lookup/route.ts
// The favorites a signed-out visitor keeps in the browser (src/lib/local-
// favorites.ts), with each product's cheapest deal now. POST because a list of
// up to 200 ids doesn't belong in a URL; it reads only, so the middleware counts
// it as a read (rate limit `read`). Unknown ids are left out without an error.
import { NextRequest, NextResponse } from "next/server";
import { lookupFavoriteProducts } from "@/lib/queries/favorites";
import { productIdsBodySchema } from "@/lib/validation/filters";

export async function POST(req: NextRequest) {
  const parsed = productIdsBodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    console.warn("[api/products/lookup] invalid input", parsed.error.issues.slice(0, 3));
    return NextResponse.json({ error: "Ongeldige invoer" }, { status: 400 });
  }
  try {
    const items = await lookupFavoriteProducts([...new Set(parsed.data.ids)]);
    return NextResponse.json({ items }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    console.error("[POST /api/products/lookup]", err);
    return NextResponse.json({ error: "Interne fout" }, { status: 500 });
  }
}
