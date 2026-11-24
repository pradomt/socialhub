# Colocar o SocialHub no ar (Hostinger Business + MySQL)

O site roda como **Aplicativo Node.js** no plano **Business** (ou Cloud) da Hostinger, com o banco **MySQL** da própria Hostinger.
Tudo é configurado por um script do PowerShell que usa a API da Hostinger.
O plano WordPress Starter não roda Node.js, por isso o upgrade é necessário.

Domínio: `socialhubstudio.com.br`

## O que você precisa
1. O plano **Business** ativo, com o domínio `socialhubstudio.com.br` aparecendo em **Websites** no hPanel.
2. Um **token da API**: hPanel → ícone do seu perfil → **API** → **Gerar token**. Copie e guarde.
3. Na mesma pasta, os arquivos `publicar-hostinger.ps1` e `socialhub-hostinger.zip`.
   O script lê as chaves da Meta e do Google do `.env` do SocialHub no computador
   (`C:\Users\mtobia1\Documents\Moises_Pessoal\Social Hub\.env`).

## Rodar
Abra o **PowerShell**, entre na pasta dos arquivos e rode:

```powershell
cd "C:\Users\mtobia1\Documents\Moises_Pessoal\Social Hub\publicar-hostinger"
powershell -ExecutionPolicy Bypass -File .\publicar-hostinger.ps1
```

Ele pede o token, e depois faz sozinho:
1. acha o site na sua conta;
2. cria o banco MySQL `socialhub` (só na primeira vez);
3. grava as variáveis de ambiente (senhas novas são geradas na primeira vez);
4. envia o zip, inicia o build e espera terminar (alguns minutos);
5. cria o Cron Job que chama o site a cada minuto;
6. confere se o site abriu.

As senhas geradas ficam no arquivo **`socialhub-producao.env`**, na mesma pasta. **Guarde esse arquivo e não compartilhe.**
Sem ele, uma nova execução gera senhas novas, e você precisa conectar de novo as redes sociais no site.

Para publicar uma versão nova: troque o zip na pasta e rode o mesmo comando.

## Depois do primeiro build
1. No hPanel, confira se o **SSL** do domínio está ativo (Websites → socialhubstudio.com.br → Segurança → SSL).
2. Avise a Meta e o Google do novo endereço:
   - **Meta** (developers.facebook.com → app SocialHub):
     - Login do Facebook → Configurações → **URIs de redirecionamento do OAuth válidos**: `https://socialhubstudio.com.br/api/meta/callback`
     - Configurações do app → Básico → **Domínios do app**: `socialhubstudio.com.br`
   - **Google** (console.cloud.google.com → Credenciais → SocialHub):
     - **URIs de redirecionamento autorizados**: `https://socialhubstudio.com.br/api/youtube/callback`
     - Tela de consentimento → Branding → **Domínios autorizados**: `socialhubstudio.com.br`
3. Abra `https://socialhubstudio.com.br/signup` e crie a sua conta. Depois da primeira conta, os cadastros fecham sozinhos.
4. Crie a marca e conecte de novo Instagram, Facebook e YouTube na aba Contas.
   Os posts agendados no computador não vão junto: agende de novo os que ainda não saíram.

## Se der erro
- **"O site não aparece na conta"**: o domínio ainda não está no plano Business. No hPanel, adicione o site (Websites → Adicionar site → Aplicativo Node.js) com o domínio `socialhubstudio.com.br` e rode de novo.
- **Aviso de que o domínio é um site WordPress**: o build substitui o WordPress. Responda `s` se não precisar dele.
- **O build falhou**: o script mostra as últimas linhas do registro. Copie e mande para o Claude.
- **O site não abre depois do build**: veja hPanel → Websites → socialhubstudio.com.br → Node.js → Logs.
- **Erro de conexão com o banco**: rode de novo com `-DbHost 127.0.0.1` no fim do comando.

## Observações técnicas
- O repositório continua em PostgreSQL para uso local. O zip da Hostinger é gerado com `node scripts/hostinger-zip.mjs`,
  que converte o banco para MySQL. As tabelas são criadas e atualizadas por `scripts/db-sync.mjs` (`prisma db push`) no build e ao iniciar.
- As imagens e vídeos enviados ficam em `/home/<usuário>/socialhub-uploads`, fora da pasta do app, então não se perdem a cada nova versão.
- Páginas públicas exigidas pelo TikTok e pelo Google: `/termos` e `/privacidade`.
