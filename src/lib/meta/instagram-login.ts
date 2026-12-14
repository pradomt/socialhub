import "server-only";
import { IG_GRAPH, graphGet } from "./graph";

// Login do Instagram ("Instagram API com login do Instagram"): conecta uma conta
// profissional do Instagram sem precisar de Página do Facebook vinculada.
// Usa o ID e a chave secreta do app do INSTAGRAM, que são diferentes dos do app da Meta
// (painel da Meta > Casos de uso > Instagram > Configuração da API com login do Instagram).
export const INSTAGRAM_SCOPES = [
  "instagram_business_basic",
  "instagram_business_content_publish",
  "instagram_business_manage_comments",
  "instagram_business_manage_insights",
];

// Tokens do login do Instagram valem 60 dias; renovamos quando faltam menos de 20.
export const IG_REFRESH_BEFORE_MS = 20 * 24 * 60 * 60 * 1000;

export function instagramConfig() {
  const appId = process.env.INSTAGRAM_APP_ID;
  const appSecret = process.env.INSTAGRAM_APP_SECRET;
  const baseUrl = process.env.APP_URL || "http://localhost:3000";
  if (!appId || !appSecret) return null;
  return { appId, appSecret, redirectUri: `${baseUrl}/api/instagram/callback` };
}

export function instagramAuthUrl(state: string) {
  const cfg = instagramConfig();
  if (!cfg) throw new Error("INSTAGRAM_APP_ID e INSTAGRAM_APP_SECRET precisam estar definidos");
  const url = new URL(process.env.INSTAGRAM_OAUTH_URL || "https://www.instagram.com/oauth/authorize");
  url.searchParams.set("client_id", cfg.appId);
  url.searchParams.set("redirect_uri", cfg.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", INSTAGRAM_SCOPES.join(","));
  url.searchParams.set("state", state);
  // Deixa escolher outra conta do Instagram, mesmo se já houver uma logada no navegador.
  url.searchParams.set("force_reauth", "true");
  return url;
}

// Troca o "code" por um token de longa duração (60 dias).
export async function exchangeInstagramCode(code: string) {
  const cfg = instagramConfig();
  if (!cfg) throw new Error("INSTAGRAM_APP_ID e INSTAGRAM_APP_SECRET precisam estar definidos");
  const tokenUrl = process.env.INSTAGRAM_TOKEN_URL || "https://api.instagram.com/oauth/access_token";
  const res = await fetch(tokenUrl, {
    method: "POST",
    body: new URLSearchParams({
      client_id: cfg.appId,
      client_secret: cfg.appSecret,
      grant_type: "authorization_code",
      redirect_uri: cfg.redirectUri,
      code: code.replace(/#_$/, ""),
    }),
    cache: "no-store",
  });
  const json = await res.json();
  // A resposta pode vir como { data: [{ access_token, ... }] } ou direto { access_token, ... }.
  const short = (json.data?.[0] ?? json) as { access_token?: string };
  if (!res.ok || !short.access_token) {
    throw new Error(`Instagram: ${json.error_message ?? json.error?.message ?? res.statusText}`);
  }
  const long = await graphGet<{ access_token: string; expires_in?: number }>(`${IG_GRAPH.replace(/\/v[\d.]+$/, "")}/access_token`, {
    grant_type: "ig_exchange_token",
    client_secret: cfg.appSecret,
    access_token: short.access_token,
  });
  return long;
}

// Renova um token do login do Instagram por mais 60 dias.
export async function refreshInstagramToken(token: string) {
  return graphGet<{ access_token: string; expires_in?: number }>(`${IG_GRAPH.replace(/\/v[\d.]+$/, "")}/refresh_access_token`, {
    grant_type: "ig_refresh_token",
    access_token: token,
  });
}

export type InstagramProfile = { id: string; user_id?: string; username?: string; name?: string; profile_picture_url?: string };

export async function instagramMe(token: string) {
  return graphGet<InstagramProfile>("/me", { fields: "id,user_id,username,name,profile_picture_url", access_token: token });
}
