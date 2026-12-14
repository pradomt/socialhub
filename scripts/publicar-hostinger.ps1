# Publica o SocialHub na Hostinger (plano Business ou Cloud) pela API da Hostinger.
#
# Uso (no PowerShell, dentro da pasta onde estão este arquivo e o socialhub-hostinger.zip):
#   powershell -ExecutionPolicy Bypass -File .\publicar-hostinger.ps1
#
# O que ele faz:
#   1. Acha o site (domínio) na sua conta Hostinger.
#   2. Cria o banco MySQL "socialhub" (só na primeira vez).
#   3. Grava as variáveis de ambiente do app Node.js.
#   4. Envia o socialhub-hostinger.zip e inicia o build do Next.js; espera terminar.
#   5. Cria o Cron Job que chama /api/cron a cada minuto (só na primeira vez).
#
# As senhas geradas ficam no arquivo socialhub-producao.env, ao lado deste script.
# Guarde esse arquivo e não compartilhe: sem ele, os logins das redes salvos no site deixam de abrir.
# Pode rodar de novo sempre que houver um zip novo: ele reaproveita o banco e as senhas.

param(
  [string]$Token = $env:HOSTINGER_API_TOKEN,
  [string]$Domain = "socialhubstudio.com.br",
  [string]$ZipPath = "",
  [string]$EnvLocal = "",
  [string]$DbHost = "localhost",
  [switch]$SemBuild
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Api = "https://developers.hostinger.com"
if ($env:HOSTINGER_API_BASE) { $Api = $env:HOSTINGER_API_BASE }
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$SecretsFile = Join-Path $Here "socialhub-producao.env"

function Step($msg) { Write-Host ""; Write-Host "==> $msg" -ForegroundColor Cyan }
function Ok($msg) { Write-Host "    $msg" -ForegroundColor Green }
function Info($msg) { Write-Host "    $msg" }
function Fail($msg) { Write-Host ""; Write-Host "ERRO: $msg" -ForegroundColor Red; exit 1 }

function Read-EnvFile($path) {
  $map = [ordered]@{}
  if ($path -and (Test-Path $path)) {
    foreach ($line in Get-Content -Path $path -Encoding UTF8) {
      $t = $line.Trim()
      if ($t -eq "" -or $t.StartsWith("#")) { continue }
      $i = $t.IndexOf("=")
      if ($i -lt 1) { continue }
      $k = $t.Substring(0, $i).Trim()
      $v = $t.Substring($i + 1).Trim()
      if ($v.Length -ge 2 -and (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'")))) { $v = $v.Substring(1, $v.Length - 2) }
      $map[$k] = $v
    }
  }
  return $map
}

function Save-Secrets($map) {
  $lines = @("# SocialHub - senhas de produção (Hostinger). NÃO compartilhe este arquivo.")
  foreach ($k in $map.Keys) { $lines += "$k=$($map[$k])" }
  Set-Content -Path $SecretsFile -Value $lines -Encoding UTF8
}

function New-Secret {
  $bytes = New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  return [Convert]::ToBase64String($bytes)
}

function New-DbPassword {
  # Letras e números (sem símbolos, para não dar problema no endereço do banco), com pelo menos
  # uma maiúscula, uma minúscula e um número.
  $chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789".ToCharArray()
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  do {
    $bytes = New-Object byte[] 24
    $rng.GetBytes($bytes)
    $p = -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
  } until ($p -cmatch "[A-Z]" -and $p -cmatch "[a-z]" -and $p -match "[0-9]")
  return $p
}

function Api($method, $path, $body = $null, $query = $null) {
  $uri = "$Api$path"
  if ($query) {
    $pairs = @()
    foreach ($k in $query.Keys) { $pairs += ("{0}={1}" -f $k, [Uri]::EscapeDataString([string]$query[$k])) }
    $uri = $uri + "?" + ($pairs -join "&")
  }
  $headers = @{ Authorization = "Bearer $Token"; Accept = "application/json" }
  for ($try = 1; $try -le 5; $try++) {
    try {
      if ($null -ne $body) {
        $json = $body | ConvertTo-Json -Depth 10 -Compress
        $bytes = [Text.Encoding]::UTF8.GetBytes($json)
        return Invoke-RestMethod -Method $method -Uri $uri -Headers $headers -ContentType "application/json; charset=utf-8" -Body $bytes
      }
      return Invoke-RestMethod -Method $method -Uri $uri -Headers $headers
    } catch {
      $resp = $_.Exception.Response
      $status = 0
      if ($resp) { $status = [int]$resp.StatusCode }
      $detail = $_.ErrorDetails.Message
      if (($status -eq 429 -or $status -eq 409 -or $status -ge 500) -and $try -lt 5) {
        Info "A Hostinger pediu para esperar (HTTP $status). Tentando de novo em 15 s..."
        Start-Sleep -Seconds 15
        continue
      }
      throw "HTTP $status em $method $path. $detail"
    }
  }
}

# ---------------------------------------------------------------------------
Write-Host "SocialHub -> Hostinger ($Domain)" -ForegroundColor White

if (-not $Token) {
  Write-Host ""
  Write-Host "Cole o token da API da Hostinger (hPanel > perfil > API) e tecle Enter."
  $sec = Read-Host "Token" -AsSecureString
  $Token = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
}
if (-not $Token) { Fail "Sem token da API." }

if (-not $ZipPath) { $ZipPath = Join-Path $Here "socialhub-hostinger.zip" }
if (-not $SemBuild -and -not (Test-Path $ZipPath)) { Fail "Não achei o zip em $ZipPath. Coloque o socialhub-hostinger.zip na mesma pasta deste script." }

# .env do computador (chaves da Meta e do Google)
if (-not $EnvLocal) {
  foreach ($c in @((Join-Path $Here ".env"), (Join-Path (Split-Path -Parent $Here) ".env"), "C:\Users\mtobia1\Documents\Moises_Pessoal\Social Hub\.env")) {
    if (Test-Path $c) { $EnvLocal = $c; break }
  }
}
$local = Read-EnvFile $EnvLocal
$secrets = Read-EnvFile $SecretsFile

# 1. Site --------------------------------------------------------------------
Step "Procurando o site $Domain na sua conta"
$sites = Api GET "/api/hosting/v1/websites" $null @{ domain = $Domain; per_page = 100 }
$site = $sites.data | Where-Object { $_.domain -and $_.domain.ToLower() -eq $Domain.ToLower() } | Select-Object -First 1
if (-not $site) { Fail "O site $Domain não aparece na conta. No hPanel, adicione o site no plano Business (Websites > Adicionar site > Aplicativo Node.js) e rode de novo." }
$User = $site.username
if (-not $User) { Fail "O site $Domain não tem usuário de hospedagem (plano Agency?). Este script funciona nos planos Business e Cloud." }
Ok "Achei: usuário $User"
if ($site.website_type -eq "wordpress") {
  Write-Host "    Atenção: hoje este domínio é um site WordPress. O build do SocialHub substitui o conteúdo dele." -ForegroundColor Yellow
  $ans = Read-Host "    Continuar? (s/n)"
  if ($ans -notmatch "^[sS]") { Fail "Cancelado. Nada foi alterado no site." }
}
$base = "/api/hosting/v1/accounts/$User"
$siteBase = "$base/websites/$Domain"

# 2. Banco MySQL ---------------------------------------------------------------
Step "Banco de dados MySQL"
$dbName = "$($User)_socialhub"
$dbs = Api GET "$base/databases" $null @{ search = "socialhub"; per_page = 100 }
$existing = $dbs.data | Where-Object { $_.name -eq $dbName } | Select-Object -First 1
if (-not $secrets["DB_PASSWORD"]) { $secrets["DB_PASSWORD"] = New-DbPassword; $newPassword = $true } else { $newPassword = $false }
$created = $false
if (-not $existing) {
  try {
    Api POST "$base/databases" @{ name = "socialhub"; user = "socialhub"; password = $secrets["DB_PASSWORD"]; website_domain = $Domain } | Out-Null
    Ok "Banco $dbName criado."
    $created = $true
  } catch {
    Info "Não consegui criar o banco ($_). Vou supor que ele já existe."
    $existing = $true
  }
}
if ($created) {
} elseif ($newPassword) {
  Api PATCH "$base/databases/$dbName/change-password" @{ password = $secrets["DB_PASSWORD"] } | Out-Null
  Ok "Banco $dbName já existia; defini uma senha nova (o arquivo de senhas não existia)."
} else {
  Ok "Banco $dbName já existe."
}
$secrets["DB_NAME"] = $dbName
$secrets["DB_USER"] = $dbName
if (-not $secrets["DB_HOST"]) { $secrets["DB_HOST"] = $DbHost }

# 3. Variáveis de ambiente ----------------------------------------------------
Step "Variáveis de ambiente"
foreach ($k in @("SESSION_SECRET", "TOKEN_ENCRYPTION_KEY", "CRON_SECRET")) {
  if (-not $secrets[$k]) { $secrets[$k] = New-Secret }
}
Save-Secrets $secrets
Ok "Senhas guardadas em $SecretsFile"

$dbUrl = "mysql://{0}:{1}@{2}:3306/{3}" -f [Uri]::EscapeDataString($secrets["DB_USER"]), [Uri]::EscapeDataString($secrets["DB_PASSWORD"]), $secrets["DB_HOST"], $secrets["DB_NAME"]
$vars = [ordered]@{
  DATABASE_URL = $dbUrl
  APP_URL = "https://$Domain"
  SESSION_SECRET = $secrets["SESSION_SECRET"]
  TOKEN_ENCRYPTION_KEY = $secrets["TOKEN_ENCRYPTION_KEY"]
  CRON_SECRET = $secrets["CRON_SECRET"]
  UPLOAD_DIR = "/home/$User/socialhub-uploads"
}
$missing = @()
foreach ($k in @("META_APP_ID", "META_APP_SECRET", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET")) {
  if ($local[$k]) { $vars[$k] = $local[$k] } else { $missing += $k }
}
if (-not $vars["META_APP_ID"]) { $vars["META_APP_ID"] = "1445771471071378"; $missing = @($missing | Where-Object { $_ -ne "META_APP_ID" }) }
foreach ($k in @("META_GRAPH_VERSION", "ALLOW_SIGNUP", "INSTAGRAM_APP_ID", "INSTAGRAM_APP_SECRET", "INSTAGRAM_CONFIG_ID")) { if ($local[$k]) { $vars[$k] = $local[$k] } }
if ($missing.Count -gt 0) {
  Write-Host "    Atenção: não achei no .env do computador: $($missing -join ', ')." -ForegroundColor Yellow
  Write-Host "    O site sobe, mas a conexão com essas redes só funciona depois de adicionar esses valores." -ForegroundColor Yellow
  if ($EnvLocal) { Info "(.env lido: $EnvLocal)" } else { Info "(nenhum .env encontrado; use -EnvLocal 'caminho\.env')" }
}
$envList = @()
foreach ($k in $vars.Keys) { $envList += @{ key = $k; value = [string]$vars[$k] } }
$envPending = $false
try {
  Api PUT "$siteBase/nodejs/builds/settings/env" @{ env_vars = $envList } | Out-Null
  Ok "$($envList.Count) variáveis gravadas."
} catch {
  # Num site que ainda não é Node.js, as variáveis só podem ser gravadas depois do primeiro build.
  Info "Ainda não deu para gravar as variáveis ($_). Gravo depois do build."
  $envPending = $true
}

# 4. Envio do zip e build -----------------------------------------------------
if (-not $SemBuild) {
  Step "Enviando o zip ($([math]::Round((Get-Item $ZipPath).Length / 1MB, 1)) MB)"
  $archive = "socialhub-hostinger.zip"
  $cred = Api POST "/api/hosting/v1/files/upload-urls" @{ username = $User; domain = $Domain }
  $target = ($cred.url.TrimEnd("/")) + "/" + $archive + "?override=true"
  $size = (Get-Item $ZipPath).Length
  $h = @{ "X-Auth" = $cred.auth_key; "X-Auth-Rest" = $cred.rest_auth_key; "Tus-Resumable" = "1.0.0"; "Upload-Length" = "$size"; "Upload-Offset" = "0" }
  Invoke-WebRequest -UseBasicParsing -Method Post -Uri $target -Headers $h -Body "" | Out-Null
  $h.Remove("Upload-Length")
  Invoke-WebRequest -UseBasicParsing -Method Patch -Uri $target -Headers $h -ContentType "application/offset+octet-stream" -InFile $ZipPath | Out-Null
  Ok "Zip enviado."

  Step "Iniciando o build do Next.js (leva alguns minutos)"
  $detected = $null
  try { $detected = Api GET "$siteBase/nodejs/builds/settings/from-archive" $null @{ archive_path = $archive } } catch { Info "Não consegui detectar as configurações automaticamente; usando as padrão." }
  $pm = "npm"
  if ($detected -and $detected.package_manager) { $pm = $detected.package_manager }
  $build = Api POST "$siteBase/nodejs/builds" @{
    node_version = 22; app_type = "next"; root_directory = "."; output_directory = ".next"; build_script = "build"; package_manager = $pm
    source_type = "archive"; source_options = @{ archive_path = $archive; message = "SocialHub: nova versão enviada pelo publicar-hostinger.ps1" }
  }
  $uuid = $build.uuid
  if (-not $uuid -and $build.data) { $uuid = $build.data.uuid }
  if (-not $uuid) { Fail "A Hostinger não devolveu o número do build. Veja em hPanel > Websites > $Domain > Implantações." }
  Info "Build $uuid"
  $state = ""
  $deadline = (Get-Date).AddMinutes(25)
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 15
    $b = Api GET "$siteBase/nodejs/builds/$uuid"
    $state = $b.state
    if (-not $state -and $b.data) { $state = $b.data.state }
    Info "  situação: $state"
    if ($state -eq "completed" -or $state -eq "failed") { break }
  }
  if ($state -ne "completed") {
    try {
      $logs = Api GET "$siteBase/nodejs/builds/$uuid/logs" $null @{ from_line = 0 }
      $text = $logs.content
      if (-not $text) { $text = ($logs | ConvertTo-Json -Depth 5) }
      $clean = $text -replace "\x1b\[[0-9;]*m", ""
      $tail = ($clean -split "`n") | Select-Object -Last 40
      Write-Host ""; Write-Host "Últimas linhas do registro do build:" -ForegroundColor Yellow
      $tail | ForEach-Object { Write-Host "  $_" }
    } catch { Info "Não consegui ler o registro do build: $_" }
    Fail "O build não terminou (situação: $state). Copie as linhas acima e mande para o Claude."
  }
  Ok "Build concluído."
}
if ($envPending) {
  Step "Gravando as variáveis de ambiente"
  Api PUT "$siteBase/nodejs/builds/settings/env" @{ env_vars = $envList } | Out-Null
  Ok "$($envList.Count) variáveis gravadas; o app reinicia sozinho."
}

# 5. Cron Job -----------------------------------------------------------------
Step "Cron Job (garante que os posts agendados saiam na hora)"
$cronCmd = "curl -s `"https://$Domain/api/cron?key=$([Uri]::EscapeDataString($secrets['CRON_SECRET']))`" > /dev/null"
$crons = Api GET "$base/cron-jobs"
$list = $crons
if ($crons.data) { $list = $crons.data }
$old = @($list | Where-Object { $_.command -and $_.command -like "*$Domain/api/cron*" })
$same = $old | Where-Object { $_.command -eq $cronCmd }
if ($same) {
  Ok "Já existe."
} else {
  foreach ($o in $old) { if ($o.uid) { try { Api DELETE "$base/cron-jobs/$($o.uid)" | Out-Null } catch { Info "Não consegui apagar um Cron Job antigo: $_" } } }
  Api POST "$base/cron-jobs" @{ time = "* * * * *"; command = $cronCmd } | Out-Null
  Ok "Criado: a cada minuto."
}

# 6. Conferência ----------------------------------------------------------------
Step "Conferindo o site"
Start-Sleep -Seconds 10
try {
  $r = Invoke-WebRequest -UseBasicParsing -Uri "https://$Domain/login" -TimeoutSec 60
  if ($r.Content -match "SocialHub") { Ok "https://$Domain está no ar." } else { Info "O site respondeu (HTTP $($r.StatusCode)), mas ainda não mostra o SocialHub. Espere 1 minuto e abra no navegador." }
} catch {
  Write-Host "    O site ainda não respondeu: $($_.Exception.Message)" -ForegroundColor Yellow
  Write-Host "    Se continuar assim, veja hPanel > Websites > $Domain > Node.js > Logs, ou mande este texto para o Claude." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "Pronto. Primeiro acesso: https://$Domain/signup" -ForegroundColor White
