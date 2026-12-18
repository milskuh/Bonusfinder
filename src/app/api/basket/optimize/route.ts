// src/app/api/basket/optimize/route.ts
// Returns the "cheapest basket" optimisation (multi-store split, single-store
// winner, savings, needs-attention). Signed in: the user's stored basket.
// Signed out: the lines in the body, { items: [{ productId, quantity }] } (at
// most 100), from the basket kept in the browser (src/lib/local-basket.ts).
// Both go through the same pure optimizeBasket().
// POST (not GET): the result depends on the live basket + current time, so it
// must never be cached. The middleware rate-limits it as a mutation, per account
// or, signed out, per IP.
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { optimizeBasketLines, optimizeUserBasket } from "@/lib/queries/basket-optimize";
import { basketLinesSchema } from "@/lib/validation/basket";

export async function POST(req: NextRequest) {
  const user = await requireUser();

  let lines: Array<{ productId: string; quantity: number }> | null = null;
  if (!user) {
    const parsed = basketLinesSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      console.warn("[api/basket/optimize] invalid input", parsed.error.issues.slice(0, 3));
      return NextResponse.json({ error: "Ongeldige invoer" }, { status: 400 });
    }
    // One line per product; the first one counts.
    const seen = new Set<string>();
    lines = parsed.data.items.filter((l) => !seen.has(l.productId) && seen.add(l.productId));
  }

  try {
    const result = user ? await optimizeUserBasket(user.id) : await optimizeBasketLines(lines ?? []);
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    console.error("[POST /api/basket/optimize]", err);
    return NextResponse.json({ error: "Interne fout" }, { status: 500 });
  }
}
