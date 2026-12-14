import { SignJWT } from "jose";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { instagramAuthUrl, instagramConfig, unifiedAuthUrl, unifiedConfig } from "@/lib/meta/instagram-login";
import { getUserId } from "@/lib/session";

// "Conectar Instagram" sem precisar de Página do Facebook vinculada.
export async function GET(req: NextRequest) {
  const userId = await getUserId();
  if (!userId) return NextResponse.redirect(new URL("/login", req.url));

  const brandId = req.nextUrl.searchParams.get("brandId") ?? "";
  const member = await db.membership.findUnique({ where: { userId_brandId: { userId, brandId } } });
  if (!member) return NextResponse.json({ error: "Marca não encontrada" }, { status: 404 });

  if (!unifiedConfig() && !instagramConfig()) {
    const back = new URL(`/dashboard/brands/${brandId}/accounts`, req.url);
    back.searchParams.set("meta", "ig-config");
    return NextResponse.redirect(back);
  }

  const state = await new SignJWT({ sub: userId, brandId })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET));
  // Apps novos da Meta: login unificado (INSTAGRAM_CONFIG_ID). Apps antigos: login do Instagram.
  return NextResponse.redirect(unifiedConfig() ? unifiedAuthUrl(state) : instagramAuthUrl(state));
}
