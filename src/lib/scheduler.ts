import { syncStaleAccounts } from "@/lib/metrics";
import { publishDuePosts } from "@/lib/publisher";

const INTERVAL_MS = 30_000;
const METRICS_CHECK_MS = 30 * 60_000;
const g = globalThis as unknown as { __socialhubScheduler?: NodeJS.Timeout; __socialhubMetrics?: NodeJS.Timeout };

// Verifica a cada 30s se há posts com horário vencido e publica.
export function startScheduler() {
  if (g.__socialhubScheduler) return;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await publishDuePosts();
    } catch (err) {
      console.error("[agendador]", err);
    } finally {
      running = false;
    }
  };
  g.__socialhubScheduler = setInterval(tick, INTERVAL_MS);

  // Métricas do dashboard: a cada 30 min, atualiza contas sem coleta há mais de 6 h.
  let syncing = false;
  const metricsTick = async () => {
    if (syncing) return;
    syncing = true;
    try {
      await syncStaleAccounts();
    } catch (err) {
      console.error("[métricas]", err);
    } finally {
      syncing = false;
    }
  };
  g.__socialhubMetrics = setInterval(metricsTick, METRICS_CHECK_MS);
  setTimeout(metricsTick, 60_000);
  console.log("[agendador] ativo, verificando posts a cada 30s");
}
