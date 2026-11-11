import { SignJWT } from "jose";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { authUrl } from "@/lib/google/youtube";
import { getUserId } from "@/lib/session";

export async function GET(req: NextRequest) {
  const userId = await getUserId();
  if (!userId) return NextResponse.redirect(new URL("/login", req.url));

  const brandId = req.nextUrl.searchParams.get("brandId") ?? "";
  const member = await db.membership.findUnique({ where: { userId_brandId: { userId, brandId } } });
  if (!member) return NextResponse.json({ error: "Marca não encontrada" }, { status: 404 });

  try {
    const state = await new SignJWT({ sub: userId, brandId })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("10m")
      .sign(new TextEncoder().encode(process.env.SESSION_SECRET));
    return NextResponse.redirect(authUrl(state));
  } catch (err) {
    console.error(err);
    return NextResponse.redirect(new URL(`/dashboard/brands/${brandId}/accounts?meta=yt-config`, req.url));
  }
}
