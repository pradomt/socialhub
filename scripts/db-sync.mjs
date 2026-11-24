// Cria/atualiza as tabelas no MySQL (Hostinger) a partir do prisma/schema.prisma.
// Roda no build e na inicialização do site. Sem DATABASE_URL de MySQL, não faz nada.
// Uso: node scripts/db-sync.mjs [--strict]
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const url = process.env.DATABASE_URL || "";
const strict = process.argv.includes("--strict");
if (!url.startsWith("mysql")) {
  console.log("[db-sync] DATABASE_URL não é MySQL; nada a fazer.");
  process.exit(0);
}
const prisma = createRequire(import.meta.url).resolve("prisma/build/index.js");
const r = spawnSync(process.execPath, [prisma, "db", "push", "--skip-generate"], { stdio: "inherit" });
if (r.status !== 0) {
  console.error("[db-sync] Não consegui atualizar as tabelas do banco (veja a mensagem acima).");
  if (strict) process.exit(r.status || 1);
}
