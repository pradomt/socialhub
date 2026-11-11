import { NextRequest, NextResponse } from "next/server";
import { syncStaleAccounts } from "@/lib/metrics";
import { publishDuePosts } from "@/lib/publisher";

// Reserva do agendador: a hospedagem pode chamar este endereço a cada minuto (Cron Job),
// caso o servidor durma ou reinicie. Protegido por CRON_SECRET.
// Ex.: https://seudominio.com/api/cron?key=SEU_CRON_SECRET
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.nextUrl.searchParams.get("key") !== secret) {
    return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  }
  await publishDuePosts();
  // Métricas em segundo plano, para não segurar a resposta.
  syncStaleAccounts().catch((err) => console.error("[métricas]", err));
  return NextResponse.json({ ok: true, at: new Date().toISOString() });
}
