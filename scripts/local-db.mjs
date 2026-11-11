// Sobe um PostgreSQL próprio do SocialHub, dentro da pasta .localdb do projeto.
// Não precisa de administrador nem mexe em outros PostgreSQL do computador.
// Uso: npm run db:local   (deixe a janela aberta enquanto usa o site)
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";

const port = Number(process.env.LOCAL_DB_PORT || 5434);
const dir = ".localdb/data";
const pg = new EmbeddedPostgres({
  databaseDir: dir,
  user: "postgres",
  password: "postgres",
  port,
  persistent: true,
  // UTF-8 explícito: no Windows o padrão seria WIN1252, que não aceita emojis.
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
});

if (!existsSync(dir)) await pg.initialise();
await pg.start();
try {
  await pg.createDatabase("socialhub");
} catch {
  // já existe
}
console.log(`Banco do SocialHub rodando em postgresql://postgres:postgres@localhost:${port}/socialhub`);
console.log("Deixe esta janela aberta. Para parar: Ctrl + C");

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
