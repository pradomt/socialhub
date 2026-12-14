import { SignJWT } from "jose";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { FACEBOOK_SCOPES, IG_VIA_PAGE_SCOPES, metaConfig } from "@/lib/meta/graph";
import { getUserId } from "@/lib/session";

export async function GET(req: NextRequest) {
  const userId = await getUserId();
  if (!userId) return NextResponse.redirect(new URL("/login", req.url));

  const brandId = req.nextUrl.searchParams.get("brandId") ?? "";
  // "facebook": só as Páginas. "instagram": o Instagram vinculado a uma Página.
  const mode = req.nextUrl.searchParams.get("mode") === "instagram" ? "instagram" : "facebook";
  const member = await db.membership.findUnique({ where: { userId_brandId: { userId, brandId } } });
  if (!member) return NextResponse.json({ error: "Marca não encontrada" }, { status: 404 });

  // "state" assinado protege contra CSRF e diz para qual marca a conexão vai.
  const state = await new SignJWT({ sub: userId, brandId, mode })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET));

  const { appId, redirectUri } = metaConfig();
  const url = new URL("https://www.facebook.com/dialog/oauth");
  url.searchParams.set("client_id", appId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("state", state);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", (mode === "instagram" ? IG_VIA_PAGE_SCOPES : FACEBOOK_SCOPES).join(","));
  return NextResponse.redirect(url);
}
