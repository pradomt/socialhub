import { jwtVerify } from "jose";
import { NextRequest, NextResponse } from "next/server";
import { decrypt, encrypt } from "@/lib/crypto";
import { db } from "@/lib/db";
import { exchangeCode, myChannels } from "@/lib/google/youtube";
import { getUserId } from "@/lib/session";

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const userId = await getUserId();
  if (!userId) return NextResponse.redirect(new URL("/login", req.url));

  let brandId: string;
  try {
    const { payload } = await jwtVerify(params.get("state") ?? "", new TextEncoder().encode(process.env.SESSION_SECRET));
    if (payload.sub !== userId || typeof payload.brandId !== "string") throw new Error();
    brandId = payload.brandId;
  } catch {
    return NextResponse.json({ error: "Link de conexão inválido ou expirado" }, { status: 400 });
  }

  const back = new URL(`/dashboard/brands/${brandId}/accounts`, req.url);
  const code = params.get("code");
  if (!code) {
    back.searchParams.set("meta", "cancelado");
    return NextResponse.redirect(back);
  }

  try {
    const tokens = await exchangeCode(code);
    const channels = await myChannels(tokens.access_token);
    if (!channels.length) {
      back.searchParams.set("meta", "yt-sem-canal");
      return NextResponse.redirect(back);
    }
    for (const ch of channels) {
      const where = { network_externalId_brandId: { network: "YOUTUBE" as const, externalId: ch.id, brandId } };
      const existing = await db.socialAccount.findUnique({ where });
      // Se o Google não mandar um refresh token novo, mantém o que já estava salvo.
      const refresh = tokens.refresh_token ?? (existing ? decrypt(existing.accessToken) : null);
      if (!refresh) throw new Error("O Google não devolveu o refresh token");
      const data = {
        name: ch.snippet.title,
        avatarUrl: ch.snippet.thumbnails?.default?.url ?? null,
        parentExternalId: ch.contentDetails?.relatedPlaylists?.uploads ?? null,
        accessToken: encrypt(refresh),
        tokenExpiresAt: null,
        metricsError: null,
      };
      await db.socialAccount.upsert({ where, create: { brandId, network: "YOUTUBE", externalId: ch.id, ...data }, update: data });
    }
    back.searchParams.set("meta", "yt-ok");
  } catch (err) {
    console.error(err);
    back.searchParams.set("meta", "erro");
  }
  return NextResponse.redirect(back);
}
