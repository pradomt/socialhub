import { SignJWT } from "jose";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { instagramAuthUrl, instagramConfig } from "@/lib/meta/instagram-login";
import { getUserId } from "@/lib/session";

// "Conectar Instagram" pelo login do próprio Instagram (não precisa de Página do Facebook).
export async function GET(req: NextRequest) {
  const userId = await getUserId();
  if (!userId) return NextResponse.redirect(new URL("/login", req.url));

  const brandId = req.nextUrl.searchParams.get("brandId") ?? "";
  const member = await db.membership.findUnique({ where: { userId_brandId: { userId, brandId } } });
  if (!member) return NextResponse.json({ error: "Marca não encontrada" }, { status: 404 });

  if (!instagramConfig()) {
    const back = new URL(`/dashboard/brands/${brandId}/accounts`, req.url);
    back.searchParams.set("meta", "ig-config");
    return NextResponse.redirect(back);
  }

  const state = await new SignJWT({ sub: userId, brandId })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET));
  return NextResponse.redirect(instagramAuthUrl(state));
}
