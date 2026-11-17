import "server-only";

// Integração com o YouTube (Google OAuth + YouTube Data API v3).
// As URLs podem ser trocadas por variáveis de ambiente só para testes com servidor falso.
const AUTH_URL = process.env.GOOGLE_AUTH_URL || "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = process.env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token";
const API = process.env.YOUTUBE_API_URL || "https://www.googleapis.com/youtube/v3";
const UPLOAD = process.env.YOUTUBE_UPLOAD_URL || "https://www.googleapis.com/upload/youtube/v3";
const ANALYTICS = process.env.YOUTUBE_ANALYTICS_URL || "https://youtubeanalytics.googleapis.com/v2";

// upload: enviar vídeos e capas. readonly: ler canal e vídeos. analytics: números por dia.
// force-ssl: publicar o primeiro comentário no vídeo.
export const YOUTUBE_SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.force-ssl",
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
];

export function googleConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const baseUrl = process.env.APP_URL || "http://localhost:3000";
  if (!clientId || !clientSecret) throw new Error("GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET precisam estar no .env");
  return { clientId, clientSecret, redirectUri: `${baseUrl}/api/youtube/callback` };
}

export function authUrl(state: string) {
  const { clientId, redirectUri } = googleConfig();
  const url = new URL(AUTH_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", YOUTUBE_SCOPES.join(" "));
  // offline + consent: garante o "refresh token", que permite publicar depois sem login.
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("state", state);
  return url;
}

type TokenResponse = { access_token: string; expires_in: number; refresh_token?: string; error?: string; error_description?: string };

async function tokenRequest(body: Record<string, string>) {
  const res = await fetch(TOKEN_URL, { method: "POST", body: new URLSearchParams(body), cache: "no-store" });
  const json = (await res.json()) as TokenResponse;
  if (!res.ok || json.error) {
    if (json.error === "invalid_grant") throw new Error("A conexão com o YouTube expirou. Conecte o YouTube de novo na aba Contas.");
    throw new Error(`Google: ${json.error_description ?? json.error ?? res.statusText}`);
  }
  return json;
}

export async function exchangeCode(code: string) {
  const { clientId, clientSecret, redirectUri } = googleConfig();
  return tokenRequest({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" });
}

// Token de acesso dura 1 hora; guardamos em memória e renovamos com o refresh token.
const cache = new Map<string, { token: string; until: number }>();
export async function accessToken(refreshToken: string) {
  const hit = cache.get(refreshToken);
  if (hit && hit.until > Date.now() + 60_000) return hit.token;
  const { clientId, clientSecret } = googleConfig();
  const r = await tokenRequest({ refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret, grant_type: "refresh_token" });
  cache.set(refreshToken, { token: r.access_token, until: Date.now() + r.expires_in * 1000 });
  return r.access_token;
}

async function api<T>(path: string, params: Record<string, string>, token: string): Promise<T> {
  const url = new URL(`${API}${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  const json = await res.json();
  if (!res.ok || json.error) throw new Error(`YouTube: ${json.error?.message ?? res.statusText}`);
  return json as T;
}

export type Channel = {
  id: string;
  snippet: { title: string; customUrl?: string; thumbnails?: { default?: { url: string } } };
  statistics?: { subscriberCount?: string; viewCount?: string; videoCount?: string; hiddenSubscriberCount?: boolean };
  contentDetails?: { relatedPlaylists?: { uploads?: string } };
};

export async function myChannels(token: string) {
  const r = await api<{ items?: Channel[] }>("/channels", { part: "snippet,statistics,contentDetails", mine: "true" }, token);
  return r.items ?? [];
}

export type Video = {
  id: string;
  snippet: { title: string; description?: string; publishedAt: string; thumbnails?: Record<string, { url: string }> };
  statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
  contentDetails?: { duration?: string };
};

// Últimos vídeos enviados ao canal, com os números de cada um.
export async function recentVideos(uploadsPlaylist: string, token: string, max = 50) {
  const list = await api<{ items?: { contentDetails: { videoId: string } }[] }>(
    "/playlistItems",
    { part: "contentDetails", playlistId: uploadsPlaylist, maxResults: String(max) },
    token,
  );
  const ids = (list.items ?? []).map((i) => i.contentDetails.videoId);
  if (!ids.length) return [];
  const r = await api<{ items?: Video[] }>("/videos", { part: "snippet,statistics,contentDetails", id: ids.join(",") }, token);
  return r.items ?? [];
}

// Duração ISO 8601 (PT1M5S) em segundos.
export function durationSeconds(iso?: string) {
  const m = iso?.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  return m ? (+(m[1] ?? 0)) * 3600 + (+(m[2] ?? 0)) * 60 + +(m[3] ?? 0) : 0;
}

// Envio "retomável": 1) manda os dados do vídeo e recebe um endereço; 2) manda o arquivo para esse endereço.
export async function uploadVideo(
  refreshToken: string,
  meta: { title: string; description: string; privacy: string; short: boolean },
  video: { data: Buffer; type: string },
) {
  const token = await accessToken(refreshToken);
  // No Short, o "#Shorts" ajuda o YouTube a classificar (vídeo vertical de até 3 min já entra como Short).
  const description = meta.short && !/#shorts/i.test(`${meta.title} ${meta.description}`) ? `${meta.description}\n\n#Shorts`.trim() : meta.description;
  const init = await fetch(`${UPLOAD}/videos?uploadType=resumable&part=snippet,status`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(video.data.length),
      "X-Upload-Content-Type": video.type,
    },
    body: JSON.stringify({
      snippet: { title: meta.title, description, categoryId: "22" },
      status: { privacyStatus: meta.privacy, selfDeclaredMadeForKids: false },
    }),
    cache: "no-store",
  });
  if (!init.ok) {
    const j = await init.json().catch(() => ({}));
    throw new Error(`YouTube: ${j.error?.message ?? init.statusText}`);
  }
  const location = init.headers.get("location");
  if (!location) throw new Error("YouTube não devolveu o endereço de envio");
  const put = await fetch(location, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": video.type, "Content-Length": String(video.data.length) },
    body: new Uint8Array(video.data),
    cache: "no-store",
  });
  const json = await put.json().catch(() => ({}));
  if (!put.ok || !json.id) throw new Error(`YouTube: ${json.error?.message ?? put.statusText}`);
  return { id: json.id as string, privacy: (json.status?.privacyStatus as string | undefined) ?? meta.privacy };
}

// Capa personalizada (o canal precisa estar verificado no YouTube para aceitar).
export async function setThumbnail(refreshToken: string, videoId: string, img: { data: Buffer; type: string }) {
  const token = await accessToken(refreshToken);
  const res = await fetch(`${UPLOAD}/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": img.type, "Content-Length": String(img.data.length) },
    body: new Uint8Array(img.data),
    cache: "no-store",
  });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new Error(j.error?.message ?? res.statusText);
  }
}

// Comentário do próprio canal no vídeo (precisa da permissão force-ssl).
export async function postVideoComment(refreshToken: string, channelId: string, videoId: string, text: string) {
  const token = await accessToken(refreshToken);
  const res = await fetch(`${API}/commentThreads?part=snippet`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify({ snippet: { channelId, videoId, topLevelComment: { snippet: { textOriginal: text } } } }),
    cache: "no-store",
  });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    const reason = j.error?.errors?.[0]?.reason ?? "";
    if (res.status === 403 && /insufficient|scope/i.test(`${reason} ${j.error?.message ?? ""}`)) {
      throw new Error("conecte o YouTube de novo na aba Contas para liberar comentários");
    }
    throw new Error(j.error?.message ?? res.statusText);
  }
}

export type DailyRow = { day: string; views: number; likes: number; comments: number; shares: number; gained: number; lost: number };

// Números por dia do canal (YouTube Analytics API). Precisa da API "YouTube Analytics" ativada no projeto.
export async function dailyAnalytics(token: string, startDate: string, endDate: string): Promise<DailyRow[]> {
  const url = new URL(`${ANALYTICS}/reports`);
  url.searchParams.set("ids", "channel==MINE");
  url.searchParams.set("startDate", startDate);
  url.searchParams.set("endDate", endDate);
  url.searchParams.set("metrics", "views,likes,comments,shares,subscribersGained,subscribersLost");
  url.searchParams.set("dimensions", "day");
  url.searchParams.set("sort", "day");
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  const json = await res.json();
  if (!res.ok || json.error) throw new Error(`YouTube Analytics: ${json.error?.message ?? res.statusText}`);
  return ((json.rows ?? []) as [string, number, number, number, number, number, number][]).map((r) => ({
    day: r[0],
    views: r[1],
    likes: r[2],
    comments: r[3],
    shares: r[4],
    gained: r[5],
    lost: r[6],
  }));
}
