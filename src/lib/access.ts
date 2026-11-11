import "server-only";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireUserId } from "@/lib/session";

// Garante que o usuário logado participa da marca; senão, 404.
export async function requireBrand(brandId: string) {
  const userId = await requireUserId();
  const brand = await db.brand.findFirst({ where: { id: brandId, memberships: { some: { userId } } } });
  if (!brand) notFound();
  return { userId, brand };
}
