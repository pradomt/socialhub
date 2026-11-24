// Gera o zip para a Hostinger (plano Business, app Node.js + MySQL).
// Uso: node scripts/hostinger-zip.mjs  ->  socialhub-hostinger.zip
// O repositório continua em PostgreSQL (uso local). O zip leva:
//  - prisma/schema.prisma convertido para MySQL (textos longos viram TEXT);
//  - sem as migrações do PostgreSQL: no MySQL as tabelas são criadas/atualizadas
//    com "prisma db push" (scripts/db-sync.mjs) no build e quando o site inicia.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const out = path.resolve(process.argv[2] || path.join(root, "socialhub-hostinger.zip"));
const SKIP = new Set(["Iniciar SocialHub.cmd", "docker-compose.yml", "railway.json", "scripts/local-db.mjs", "scripts/publicar-hostinger.ps1"]);

export function toMysqlSchema(src) {
  let s = src.replace(/provider\s*=\s*"postgresql"/, 'provider = "mysql"');
  // Campos usados em índices/chaves ficam VARCHAR(191); o resto vira TEXT.
  const lines = s.split("\n");
  const out = [];
  let block = [];
  const flush = () => {
    const indexed = new Set();
    for (const l of block) {
      const m = l.match(/@@(?:unique|index|id)\(\[([^\]]+)\]/);
      if (m) m[1].split(",").forEach((f) => indexed.add(f.trim()));
    }
    for (const l of block) {
      const f = l.match(/^(\s*)(\w+)(\s+)String(\??)(.*)$/);
      if (f && !/@id|@unique|@default|@db\./.test(f[5]) && !indexed.has(f[2]) && !/Id$/.test(f[2])) {
        const [, ind, name, sp, opt, rest] = f;
        const [attrs, comment = ""] = rest.split(/(?=\/\/)/);
        out.push(`${ind}${name}${sp}String${opt}${attrs.trimEnd()} @db.Text${comment ? " " + comment : ""}`);
      } else out.push(l);
    }
    block = [];
  };
  let inModel = false;
  for (const l of lines) {
    if (/^model\s+\w+\s*\{/.test(l)) { inModel = true; out.push(l); continue; }
    if (inModel && /^\}/.test(l)) { flush(); inModel = false; out.push(l); continue; }
    if (inModel) block.push(l); else out.push(l);
  }
  return out.join("\n");
}

function main() {
  const files = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "socialhub-zip-"));
  for (const f of files) {
    if (SKIP.has(f) || f.startsWith("prisma/migrations/")) continue;
    fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true });
    fs.copyFileSync(path.join(root, f), path.join(tmp, f));
  }
  const schemaPath = path.join(tmp, "prisma/schema.prisma");
  fs.writeFileSync(schemaPath, toMysqlSchema(fs.readFileSync(schemaPath, "utf8")));
  const pkgPath = path.join(tmp, "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  // As tabelas são criadas/atualizadas no build e de novo ao iniciar (o que vier primeiro com o banco no ar).
  pkg.scripts.build = "node scripts/db-sync.mjs && next build";
  pkg.scripts.start = "node scripts/db-sync.mjs && next start";
  delete pkg.scripts["db:local"];
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
  fs.rmSync(out, { force: true });
  if (process.platform === "win32") {
    execFileSync("powershell", ["-NoProfile", "-Command", `Compress-Archive -Path '${tmp}\\*' -DestinationPath '${out}'`], { stdio: "inherit" });
  } else {
    execFileSync("zip", ["-q", "-r", out, "."], { cwd: tmp, stdio: "inherit" });
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`Zip criado: ${out}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"))) main();
