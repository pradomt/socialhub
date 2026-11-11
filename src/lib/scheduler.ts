import { publishDuePosts } from "@/lib/publisher";

const INTERVAL_MS = 30_000;
const g = globalThis as unknown as { __socialhubScheduler?: NodeJS.Timeout };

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
  console.log("[agendador] ativo, verificando posts a cada 30s");
}
