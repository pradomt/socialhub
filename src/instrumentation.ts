// Roda uma vez quando o servidor sobe: liga o agendador de publicações.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.DISABLE_SCHEDULER !== "1") {
    const { startScheduler } = await import("./lib/scheduler");
    startScheduler();
  }
}
