import "server-only";

const VERSION = process.env.META_GRAPH_VERSION || "v23.0";
// META_GRAPH_URL só é usado em testes, para apontar para um servidor falso.
export const GRAPH = process.env.META_GRAPH_URL || `https://graph.facebook.com/${VERSION}`;
// Contas do Instagram conectadas pelo login do Instagram (sem Página do Facebook)
// usam outro endereço da API. INSTAGRAM_GRAPH_URL só é usado em testes.
export const IG_GRAPH = process.env.INSTAGRAM_GRAPH_URL || `https://graph.instagram.com/${VERSION}`;

// Tokens do login do Instagram começam com "IG" (os da Meta/Facebook começam com "EAA").
// Assim todas as chamadas (publicar, comentar, métricas) vão para o endereço certo.
export function isInstagramLoginToken(token: string | undefined | null) {
  return !!token && token.startsWith("IG");
}

function baseFor(token: string | undefined | null) {
  return isInstagramLoginToken(token) ? IG_GRAPH : GRAPH;
}

// Permissões pedidas no login do Facebook. Em modo desenvolvimento funcionam
// para quem tem papel no app (admin/desenvolvedor/testador), sem App Review.
// "facebook": só as Páginas. "instagram": o Instagram vinculado a uma Página
// (o jeito antigo, que precisa do mesmo login para a Página e o Instagram).
export const FACEBOOK_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
  "read_insights",
  "business_management",
  // Para publicar o "primeiro comentário".
  "pages_manage_engagement",
  "pages_read_user_content", // dependência de pages_manage_engagement
];

export const IG_VIA_PAGE_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  // Para subir a imagem temporária na Página (o Instagram precisa de uma URL pública).
  "pages_manage_posts",
  "business_management",
  "instagram_basic",
  "instagram_content_publish",
  "instagram_manage_insights",
  "instagram_manage_comments",
];

export function metaConfig() {
  const appId = process.env.META_APP_ID;
  const appSecret = process.env.META_APP_SECRET;
  const baseUrl = process.env.APP_URL || "http://localhost:3000";
  if (!appId || !appSecret) throw new Error("META_APP_ID e META_APP_SECRET precisam estar definidos");
  return { appId, appSecret, redirectUri: `${baseUrl}/api/meta/callback` };
}

export async function graphGet<T>(path: string, params: Record<string, string>): Promise<T> {
  const url = new URL(path.startsWith("http") ? path : `${baseFor(params.access_token)}${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { cache: "no-store" });
  const json = await res.json();
  if (!res.ok || json.error) {
    throw new Error(`Meta API: ${json.error?.message ?? res.statusText}`);
  }
  return json as T;
}

// POST na Graph API. Aceita campos simples ou um FormData (para upload de arquivo).
export async function graphPost<T>(path: string, body: Record<string, string> | FormData): Promise<T> {
  const token = body instanceof FormData ? String(body.get("access_token") ?? "") : body.access_token;
  const res = await fetch(`${baseFor(token)}${path}`, {
    method: "POST",
    body: body instanceof FormData ? body : new URLSearchParams(body),
    cache: "no-store",
  });
  const json = await res.json();
  if (!res.ok || json.error) {
    throw new Error(`Meta API: ${json.error?.error_user_msg ?? json.error?.message ?? res.statusText}`);
  }
  return json as T;
}

export type MetaPage = {
  id: string;
  name: string;
  access_token: string;
  picture?: { data?: { url?: string } };
  instagram_business_account?: { id: string; username?: string; profile_picture_url?: string };
};

// Troca o "code" do OAuth por um token de usuário de longa duração (~60 dias).
export async function exchangeCodeForUserToken(code: string) {
  const { appId, appSecret, redirectUri } = metaConfig();
  const short = await graphGet<{ access_token: string }>("/oauth/access_token", {
    client_id: appId,
    client_secret: appSecret,
    redirect_uri: redirectUri,
    code,
  });
  const long = await graphGet<{ access_token: string; expires_in?: number }>("/oauth/access_token", {
    grant_type: "fb_exchange_token",
    client_id: appId,
    client_secret: appSecret,
    fb_exchange_token: short.access_token,
  });
  return long;
}

// Lista as Páginas do usuário e o Instagram profissional vinculado a cada uma.
// Os tokens de Página obtidos a partir de um token de usuário longo não expiram.
export async function listPages(userToken: string, withInstagram = true): Promise<MetaPage[]> {
  const pages: MetaPage[] = [];
  let next: string | undefined = `${GRAPH}/me/accounts`;
  let params: Record<string, string> = {
    access_token: userToken,
    fields: `id,name,access_token,picture{url}${withInstagram ? ",instagram_business_account{id,username,profile_picture_url}" : ""}`,
    limit: "100",
  };
  while (next) {
    const page: { data: MetaPage[]; paging?: { next?: string } } = await graphGet(next, params);
    pages.push(...page.data);
    next = page.paging?.next;
    params = {};
  }
  return pages;
}
