// src/app/api/favorites/merge/route.ts
// On sign-in, the favorites kept in this browser (src/lib/local-favorites.ts)
// move to the account; the browser then empties its list. Products that no
// longer exist are skipped, and ones already in the account stay as they are.
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { idsToMerge } from "@/lib/local-favorites";
import { productIdsBodySchema } from "@/lib/validation/filters";

export async function POST(req: NextRequest) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });

  const parsed = productIdsBodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    console.warn("[api/favorites/merge] invalid input", parsed.error.issues.slice(0, 3));
    return NextResponse.json({ error: "Ongeldige invoer" }, { status: 400 });
  }

  const have = await db.favorite.findMany({ where: { userId: user.id }, select: { productId: true } });
  const wanted = idsToMerge(parsed.data.ids, have.map((f) => f.productId));
  const existing = wanted.length
    ? await db.product.findMany({ where: { id: { in: wanted } }, select: { id: true } })
    : [];
  const known = new Set(existing.map((p) => p.id));
  // Oldest first, so the newest local favorite gets the newest createdAt and
  // tops the list, as it did on this device.
  const toAdd = wanted.filter((id) => known.has(id)).reverse();
  const now = Date.now();
  const { count } = toAdd.length
    ? await db.favorite.createMany({
        data: toAdd.map((productId, i) => ({ userId: user.id, productId, createdAt: new Date(now + i) })),
        skipDuplicates: true,
      })
    : { count: 0 };
  return NextResponse.json({ added: count });
}
