// src/app/api/basket/merge/route.ts
// On sign-in, the basket kept in this browser (src/lib/local-basket.ts) moves
// to the account; the browser then empties its basket. Where both have the same
// product, the higher quantity wins. Products that no longer exist are skipped.
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { basketMergePlan } from "@/lib/local-basket";
import { basketLinesSchema } from "@/lib/validation/basket";

export async function POST(req: NextRequest) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });

  const parsed = basketLinesSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    console.warn("[api/basket/merge] invalid input", parsed.error.issues.slice(0, 3));
    return NextResponse.json({ error: "Ongeldige invoer" }, { status: 400 });
  }

  const account = await db.basketItem.findMany({
    where: { userId: user.id },
    select: { productId: true, quantity: true },
  });
  const plan = basketMergePlan(parsed.data.items, account);
  const existing = plan.create.length
    ? await db.product.findMany({ where: { id: { in: plan.create.map((l) => l.productId) } }, select: { id: true } })
    : [];
  const known = new Set(existing.map((p) => p.id));
  const create = plan.create.filter((l) => known.has(l.productId));

  // In the order they were added on this device, after what the account had.
  const now = Date.now();
  await db.$transaction([
    db.basketItem.createMany({
      data: create.map((l, i) => ({
        userId: user.id,
        productId: l.productId,
        quantity: l.quantity,
        createdAt: new Date(now + i),
      })),
      skipDuplicates: true,
    }),
    ...plan.update.map((l) =>
      db.basketItem.updateMany({
        // Only raise: a quantity set in another tab meanwhile isn't lowered.
        where: { userId: user.id, productId: l.productId, quantity: { lt: l.quantity } },
        data: { quantity: l.quantity },
      }),
    ),
  ]);
  return NextResponse.json({ added: create.length, raised: plan.update.length });
}
