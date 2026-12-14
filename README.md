# SocialHub

Plataforma web para planejar, agendar, publicar e analisar posts em redes sociais.
Primeira versão: **Instagram** e **Facebook** (via API da Meta).

## Roadmap do MVP

- [x] Base do projeto (Next.js + TypeScript + Tailwind + Prisma/PostgreSQL)
- [x] Login por e-mail e senha, sessão em cookie assinado
- [x] Marcas (cada marca agrupa contas sociais; vários usuários por marca)
- [x] Conectar Instagram e Facebook (OAuth da Meta, tokens criptografados)
- [x] Escolher quais Páginas/Instagrams ficam em cada marca
- [x] Editor de post com imagens (carrossel), prévia por rede, rascunho, agendar ou publicar agora
- [x] Planejador: visões Dia, Semana, Mês e Lista, clicar no horário para criar, arrastar para reagendar, filtros e busca
- [x] Janela de criação: tipo por rede (Instagram Feed/Reel/Story, Facebook Post/Reel/Story), legenda por rede, contadores, primeiro comentário, notas, validação ao vivo
- [x] Vídeo/Reels no Facebook e Instagram (upload direto, sem URL pública)
- [x] Publicação automática no horário (agendador interno a cada 30s)
- [ ] Analytics: seguidores, alcance e engajamento
- [ ] YouTube (Shorts) e TikTok
- [ ] Mapa de melhor horário, aprovação, biblioteca, filas automáticas, lixeira

## Rodando localmente

```bash
cp .env.example .env          # ajuste SESSION_SECRET, TOKEN_ENCRYPTION_KEY e o app da Meta
npm install
npm run db:local              # banco próprio do SocialHub (pasta .localdb, porta 5434); deixe aberto
                              # (ou use docker compose up -d e a porta 5432)
npm run db:deploy             # cria/atualiza as tabelas
npm run dev                   # http://localhost:3000
```

Com o banco local, use `DATABASE_URL="postgresql://postgres:postgres@localhost:5434/socialhub"`.
O agendador roda junto com o site: enquanto `npm run dev` estiver aberto, os posts saem no horário.

### Como funciona a publicação

- **Facebook:** texto puro vai para o feed. Uma imagem vira foto, e várias imagens viram um post com todas.
- **Instagram:** a API exige uma URL pública da imagem. No Instagram vinculado a uma Página, a imagem é
  enviada antes para a Página, sem publicar, e o Instagram usa o endereço gerado pelo Facebook (funciona no
  `localhost`). No Instagram conectado pelo login do Instagram, o site gera um link público temporário.
  Com 2 a 10 imagens, vira carrossel.
- **Vídeo:** um vídeo vira Reel no Instagram (upload "resumable") e Reel ou vídeo no feed do Facebook.
- **Primeiro comentário:** exige as permissões `instagram_manage_comments` e `pages_manage_engagement` no app da Meta.

## Configurar o app da Meta

Em developers.facebook.com → seu app → **Casos de uso**, adicione as permissões abaixo (em modo
desenvolvimento não precisa de análise da Meta, basta ter papel no app):

- **Gerenciar tudo na sua Página:** `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`,
  `read_insights`, `business_management`, `pages_manage_engagement`, `pages_read_user_content`
- **Instagram (configuração com login do Facebook):** `instagram_basic`, `instagram_content_publish`,
  `instagram_manage_insights`, `instagram_manage_comments`

### Conectar Instagram sem Página (login unificado, apps novos)

Apps da Meta criados recentemente não têm mais o "login do Instagram"; usam o **login unificado**:

1. **Casos de uso** → Instagram → **Personalizar** → **Configuração da API com login unificado** →
   **Criar nova configuração** (token de usuário do sistema, ativo: conta do Instagram). Em "Editar permissões",
   inclua `instagram_content_publish`, `instagram_manage_comments` e `instagram_manage_insights`.
2. Em **URL de redirecionamento**, cadastre `https://SEU-DOMINIO/api/instagram/callback` e salve.
3. Copie o **ID da configuração** para `INSTAGRAM_CONFIG_ID` no `.env` (usa o mesmo `META_APP_ID`/`META_APP_SECRET`).
4. Em modo desenvolvimento, convide a conta como **Testador do Instagram** e aceite o convite no Instagram.

Com `INSTAGRAM_CONFIG_ID` definido, o botão usa o login unificado. Sem ele, usa o login do Instagram abaixo.

### Conectar Instagram sem Página (login do Instagram, apps antigos)

O botão **Conectar Instagram** usa a "API do Instagram com login do Instagram", que não precisa de Página do
Facebook e aceita contas de outros donos. No mesmo app da Meta:

1. **Casos de uso** → Instagram → **Configuração da API com login do Instagram**. Adicione as permissões
   `instagram_business_basic`, `instagram_business_content_publish`, `instagram_business_manage_comments` e
   `instagram_business_manage_insights`.
2. Na mesma tela, em **Configurar o login comercial do Instagram**, cadastre o URI de redirecionamento
   `https://SEU-DOMINIO/api/instagram/callback` (o Instagram exige https).
3. Copie o **ID do app do Instagram** e a **Chave secreta do app do Instagram** (são diferentes dos da Meta) para
   `INSTAGRAM_APP_ID` e `INSTAGRAM_APP_SECRET` no `.env`.
4. Em modo desenvolvimento: **Funções do app** → **Testadores do Instagram** → adicione o @ da conta. Depois, no
   Instagram dessa conta: Configurações → Apps e sites → Convites de testador → Aceitar.

Contas conectadas assim recebem as fotos e vídeos por um link público e temporário do próprio site
(`/api/public-media/...`), então a publicação funciona com o site no ar (APP_URL com o domínio). O acesso
vale 60 dias e é renovado sozinho pelo agendador.

Depois de mudar permissões, conecte de novo na aba Contas da marca.

## Estrutura

- `prisma/schema.prisma` — modelo de dados (usuários, marcas, contas, posts, destinos, métricas)
- `src/lib/` — banco (`db.ts`) e sessão (`session.ts`)
- `src/app/actions.ts` — cadastro, login, logout e criação de marca
- `src/app/dashboard/` — área logada
