import { jwtVerify } from "jose";
import { NextRequest, NextResponse } from "next/server";
import { encrypt } from "@/lib/crypto";
import { db } from "@/lib/db";
import {
  assignedInstagramAccounts,
  exchangeInstagramCode,
  exchangeUnifiedCode,
  instagramMe,
  unifiedConfig,
} from "@/lib/meta/instagram-login";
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
    if (unifiedConfig()) {
      // Login unificado: token de usuário do sistema, uma ou mais contas escolhidas pela pessoa.
      const token = await exchangeUnifiedCode(code);
      const list = await assignedInstagramAccounts(token.access_token);
      if (!list.length) throw new Error("Nenhuma conta do Instagram foi compartilhada no login.");
      for (const ig of list) {
        await saveInstagram(brandId, ig.id, ig.username ?? "Instagram", ig.profile_picture_url, token.access_token, token.expires_in);
      }
    } else {
      const token = await exchangeInstagramCode(code);
      const me = await instagramMe(token.access_token);
      // user_id é o ID da conta profissional, usado para publicar e ler métricas.
      await saveInstagram(
        brandId,
        me.user_id ?? me.id,
        me.username ?? me.name ?? "Instagram",
        me.profile_picture_url,
        token.access_token,
        token.expires_in ?? 60 * 24 * 3600,
      );
    }
    back.searchParams.set("meta", "ig-ok");
  } catch (err) {
    console.error(err);
    back.searchParams.set("meta", "erro");
    back.searchParams.set("detalhe", (err instanceof Error ? err.message : String(err)).slice(0, 200));
  }
  return NextResponse.redirect(back);
}

async function saveInstagram(
  brandId: string,
  externalId: string,
  name: string,
  avatarUrl: string | undefined,
  token: string,
  expiresIn: number | undefined,
) {
  const data = {
    name,
    // Sem Página vinculada: as fotos e vídeos vão por link público do site.
    parentExternalId: null,
    avatarUrl: avatarUrl ?? null,
    accessToken: encrypt(token),
    tokenExpiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000) : null,
  };
  await db.socialAccount.upsert({
    where: { network_externalId_brandId: { network: "INSTAGRAM", externalId, brandId } },
    create: { brandId, network: "INSTAGRAM", externalId, ...data },
    update: data,
  });
}
