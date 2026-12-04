import type { Network } from "@prisma/client";
import { NextRequest } from "next/server";
import { requireBrand } from "@/lib/access";
import { db } from "@/lib/db";

// CSV com as publicações do período (abre direto no Excel).
export async function GET(req: NextRequest, { params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  const { brand } = await requireBrand(brandId);
  const days = Math.min(365, Math.max(1, Number(req.nextUrl.searchParams.get("days")) || 30));
  const netParam = req.nextUrl.searchParams.get("net");
  const net = netParam === "FACEBOOK" || netParam === "INSTAGRAM" || netParam === "YOUTUBE" ? (netParam as Network) : undefined;
  const items = await db.contentItem.findMany({
    where: {
      account: { brandId, ...(net ? { network: net } : {}) },
      publishedAt: { gte: new Date(Date.now() - days * 86_400_000) },
    },
    include: { account: true },
    orderBy: { publishedAt: "desc" },
  });
  const cell = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const date = new Intl.DateTimeFormat("pt-BR", { timeZone: brand.timezone, dateStyle: "short", timeStyle: "short" });
  const header = ["Data", "Rede", "Conta", "Tipo", "Texto", "Visualizações", "Alcance", "Curtidas", "Comentários", "Compartilhamentos", "Salvos", "Interações", "Link"];
  const rows = items.map((c) => [
    date.format(c.publishedAt),
    { INSTAGRAM: "Instagram", FACEBOOK: "Facebook", YOUTUBE: "YouTube" }[c.account.network],
    c.account.name,
    c.type,
    c.caption?.replace(/\s+/g, " "),
    c.views,
    c.reach,
    c.likes,
    c.comments,
    c.shares,
    c.saves,
    c.interactions,
    c.permalink,
  ]);
  // Ponto e vírgula + BOM: o Excel em português abre as colunas e os acentos certinhos.
  const csv = "﻿" + [header, ...rows].map((r) => r.map(cell).join(";")).join("\r\n");
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="socialhub-publicacoes-${days}dias.csv"`,
    },
  });
}
