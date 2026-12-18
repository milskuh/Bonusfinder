// src/app/api/favorites/route.ts
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { favoriteBodySchema } from "@/lib/validation/filters";
import { favoriteProductInclude } from "@/lib/queries/favorites";
import { db } from "@/lib/db";

export async function GET() {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });

  const favorites = await db.favorite.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    // The product with its cheapest deal you can buy now (shared with
    // POST /api/products/lookup, the signed-out favorites).
    include: { product: { include: favoriteProductInclude(new Date()) } },
  });
  return NextResponse.json({ items: favorites });
}

export async function POST(req: NextRequest) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });

  const parsed = favoriteBodySchema.safeParse(await req.json());
  if (!parsed.success) {
    // Log validation detail server-side; return a generic 400 to the client.
    console.warn("[api/favorites] invalid input", parsed.error.issues);
    return NextResponse.json({ error: "Ongeldige invoer" }, { status: 400 });
  }

  const favorite = await db.favorite.upsert({
    where: { userId_productId: { userId: user.id, productId: parsed.data.productId } },
    update: {},
    create: { userId: user.id, productId: parsed.data.productId },
  });
  return NextResponse.json({ favorite }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });

  const parsed = favoriteBodySchema.safeParse(await req.json());
  if (!parsed.success) {
    // Log validation detail server-side; return a generic 400 to the client.
    console.warn("[api/favorites] invalid input", parsed.error.issues);
    return NextResponse.json({ error: "Ongeldige invoer" }, { status: 400 });
  }

  await db.favorite.deleteMany({
    where: { userId: user.id, productId: parsed.data.productId },
  });
  return NextResponse.json({ ok: true });
}
