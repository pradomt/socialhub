import { jwtVerify } from "jose";
import { NextRequest, NextResponse } from "next/server";
import { encrypt } from "@/lib/crypto";
import { db } from "@/lib/db";
import { exchangeInstagramCode, instagramMe } from "@/lib/meta/instagram-login";
import { getUserId } from "@/lib/session";

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const userId = await getUserId();
  if (!userId) return NextResponse.redirect(new URL("/login", req.url));

  let brandId: string;
  try {
    const { payload } = await jwtVerify(
      params.get("state") ?? "",
      new TextEncoder().encode(process.env.SESSION_SECRET),
    );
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
    const token = await exchangeInstagramCode(code);
    const me = await instagramMe(token.access_token);
    // user_id é o ID da conta profissional, usado para publicar e ler métricas.
    const externalId = me.user_id ?? me.id;
    const data = {
      name: me.username ?? me.name ?? "Instagram",
      // Sem Página vinculada: é assim que o sistema sabe que a conta veio do login do Instagram.
      parentExternalId: null,
      avatarUrl: me.profile_picture_url ?? null,
      accessToken: encrypt(token.access_token),
      tokenExpiresAt: new Date(Date.now() + (token.expires_in ?? 60 * 24 * 3600) * 1000),
    };
    await db.socialAccount.upsert({
      where: { network_externalId_brandId: { network: "INSTAGRAM", externalId, brandId } },
      create: { brandId, network: "INSTAGRAM", externalId, ...data },
      update: data,
    });
    back.searchParams.set("meta", "ig-ok");
  } catch (err) {
    console.error(err);
    back.searchParams.set("meta", "erro");
    back.searchParams.set("detalhe", (err instanceof Error ? err.message : String(err)).slice(0, 200));
  }
  return NextResponse.redirect(back);
}
