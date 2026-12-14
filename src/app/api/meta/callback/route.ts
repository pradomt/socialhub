import { jwtVerify } from "jose";
import { NextRequest, NextResponse } from "next/server";
import { encrypt } from "@/lib/crypto";
import { db } from "@/lib/db";
import { exchangeCodeForUserToken, listPages } from "@/lib/meta/graph";
import { getUserId } from "@/lib/session";

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const userId = await getUserId();
  if (!userId) return NextResponse.redirect(new URL("/login", req.url));

  let brandId: string;
  let mode: "facebook" | "instagram";
  try {
    const { payload } = await jwtVerify(
      params.get("state") ?? "",
      new TextEncoder().encode(process.env.SESSION_SECRET),
    );
    if (payload.sub !== userId || typeof payload.brandId !== "string") throw new Error();
    brandId = payload.brandId;
    mode = payload.mode === "instagram" ? "instagram" : "facebook";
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
    const userToken = await exchangeCodeForUserToken(code);
    const pages = await listPages(userToken.access_token, mode === "instagram");
    let found = 0;
    for (const p of pages) {
      if (mode === "facebook") {
        await upsertAccount(brandId, "FACEBOOK", p.id, null, p.name, p.picture?.data?.url, p.access_token);
        found++;
        continue;
      }
      const ig = p.instagram_business_account;
      if (ig) {
        // A publicação no Instagram usa o token da Página vinculada.
        await upsertAccount(brandId, "INSTAGRAM", ig.id, p.id, ig.username ?? p.name, ig.profile_picture_url, p.access_token);
        found++;
      }
    }
    if (found) back.pathname += "/select";
    else back.searchParams.set("meta", mode === "facebook" ? "sem-paginas" : "sem-instagram");
  } catch (err) {
    console.error(err);
    back.searchParams.set("meta", "erro");
  }
  return NextResponse.redirect(back);
}

async function upsertAccount(
  brandId: string,
  network: "FACEBOOK" | "INSTAGRAM",
  externalId: string,
  parentExternalId: string | null,
  name: string,
  avatarUrl: string | undefined,
  token: string,
) {
  const data = { name, parentExternalId, avatarUrl: avatarUrl ?? null, accessToken: encrypt(token), tokenExpiresAt: null };
  await db.socialAccount.upsert({
    where: { network_externalId_brandId: { network, externalId, brandId } },
    create: { brandId, network, externalId, ...data },
    update: data,
  });
}
