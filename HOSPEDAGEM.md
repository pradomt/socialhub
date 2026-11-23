# Colocar o SocialHub no ar (Hostinger, Aplicativo Node.js)

Vale para os planos **Business** e **Cloud** da Hostinger, que rodam aplicativos Node.js.
O banco fica no **Neon** (PostgreSQL grátis), porque esses planos só oferecem MySQL.

## 1. Banco de dados (Neon)
1. Crie uma conta em https://neon.tech (pode entrar com o Google).
2. Crie um projeto chamado `socialhub`, região **AWS São Paulo (sa-east-1)**.
3. No painel, clique em **Connect**, desligue a opção **Connection pooling** e copie o endereço.
   Ele começa com `postgresql://` e termina com `?sslmode=require`. Esse é o `DATABASE_URL`.

## 2. Senhas do site
Abra o **PowerShell** no Windows e rode três vezes o comando abaixo, guardando cada resultado:

```powershell
[Convert]::ToBase64String((1..32 | ForEach-Object { Get-Random -Maximum 256 }))
```

Use um para `SESSION_SECRET`, outro para `TOKEN_ENCRYPTION_KEY` e outro para `CRON_SECRET`.

## 3. Subir o site na Hostinger
1. No hPanel: **Websites → Adicionar site → Aplicativos Node.js** (ou "Node.js Web App").
2. Escolha **Enviar arquivos** e mande o arquivo `socialhub-hostinger.zip`.
3. Confira as configurações:
   - Framework: **Next.js**
   - Versão do Node: **22** (ou 20)
   - Comando de build: `npm run build`
   - Comando de início: `npm start`
4. Em **Variáveis de ambiente**, adicione:

| Nome | Valor |
|---|---|
| `DATABASE_URL` | endereço do Neon (passo 1) |
| `APP_URL` | `https://socialhubstudio.com.br` (sem barra no final) |
| `SESSION_SECRET` | senha 1 (passo 2) |
| `TOKEN_ENCRYPTION_KEY` | senha 2 (passo 2) |
| `CRON_SECRET` | senha 3 (passo 2) |
| `META_APP_ID` | `1445771471071378` |
| `META_APP_SECRET` | a chave secreta da Meta (a mesma do `.env` do computador) |
| `GOOGLE_CLIENT_ID` | o mesmo do `.env` do computador |
| `GOOGLE_CLIENT_SECRET` | o mesmo do `.env` do computador |

5. Ligue o seu domínio a esse aplicativo e ative o **SSL** (https).
6. Clique em **Implantar**. Na primeira vez, o próprio site cria as tabelas no banco.

## 4. Agendador (Cron Job)
O SocialHub publica sozinho, mas por garantia crie um Cron Job que chama o site a cada minuto:
- hPanel → **Avançado → Cron Jobs** → tipo **Personalizado**, frequência **a cada minuto**:

```
curl -s "https://socialhubstudio.com.br/api/cron?key=SENHA_3_DO_CRON"
```

## 5. Avisar a Meta e o Google do novo endereço
- **Meta** (developers.facebook.com → app SocialHub):
  - Login do Facebook → Configurações → **URIs de redirecionamento do OAuth válidos**: adicione `https://socialhubstudio.com.br/api/meta/callback`
  - Configurações do app → Básico → **Domínios do app**: `socialhubstudio.com.br`
- **Google** (console.cloud.google.com → Credenciais → SocialHub local):
  - **URIs de redirecionamento autorizados**: adicione `https://socialhubstudio.com.br/api/youtube/callback`
  - Tela de consentimento → Branding → **Domínios autorizados**: `socialhubstudio.com.br`

Pode manter os endereços `localhost`, assim a versão do computador continua funcionando.

## 6. Primeiro acesso
1. Abra `https://socialhubstudio.com.br/signup` e crie a sua conta. Depois da primeira conta, os cadastros fecham sozinhos.
2. Crie a marca e conecte de novo **Instagram e Facebook** e o **YouTube** na aba Contas.
3. Os posts agendados no computador não vão junto: agende de novo os que ainda não saíram, no site novo.

## Observações
- Páginas públicas exigidas pelo TikTok e pelo Google: `/termos` e `/privacidade`.
- As imagens e vídeos enviados ficam na pasta `uploads` do aplicativo. Se você enviar uma nova versão do zip, publique antes os posts que já estão agendados ou reenvie a mídia deles.

## Se der erro
- **Erro no build** (a implantação para no `npm run build`): abra o registro (log) da implantação no hPanel e copie as últimas linhas.
  O zip de 23/11/2026 já corrige o erro anterior: as bibliotecas de estilo (Tailwind) e o TypeScript estavam como "desenvolvimento" e a Hostinger não as instala.
- **Site mostra erro 503 ou não abre depois do build**: quase sempre é variável de ambiente faltando ou `DATABASE_URL` errado. Confira a tabela do passo 3 e clique em **Reiniciar**.
- **Aparece a página padrão da Hostinger**: o domínio ainda não está ligado ao aplicativo Node.js (passo 3.5). Se você tinha enviado arquivos para `public_html`, apague-os.
