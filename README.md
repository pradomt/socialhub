# SocialHub

Plataforma web para planejar, agendar, publicar e analisar posts em redes sociais.
Primeira versão: **Instagram** e **Facebook** (via API da Meta).

## Roadmap do MVP

- [x] Base do projeto (Next.js + TypeScript + Tailwind + Prisma/PostgreSQL)
- [x] Login por e-mail e senha, sessão em cookie assinado
- [x] Marcas (cada marca agrupa contas sociais; vários usuários por marca)
- [x] Conectar Instagram e Facebook (OAuth da Meta, tokens criptografados)
- [ ] Editor de post com mídia e prévia por rede
- [ ] Calendário com rascunhos e agendamento
- [ ] Worker de publicação (fila de jobs)
- [ ] Analytics: seguidores, alcance e engajamento

## Rodando localmente

```bash
cp .env.example .env          # ajuste SESSION_SECRET
docker compose up -d          # sobe o PostgreSQL
npm install
npm run db:migrate            # cria as tabelas
npm run dev                   # http://localhost:3000
```

## Estrutura

- `prisma/schema.prisma` — modelo de dados (usuários, marcas, contas, posts, destinos, métricas)
- `src/lib/` — banco (`db.ts`) e sessão (`session.ts`)
- `src/app/actions.ts` — cadastro, login, logout e criação de marca
- `src/app/dashboard/` — área logada
