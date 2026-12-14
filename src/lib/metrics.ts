import "server-only";
import type { SocialAccount } from "@prisma/client";
import { decrypt, encrypt } from "@/lib/crypto";
import { IG_REFRESH_BEFORE_MS, refreshInstagramToken } from "@/lib/meta/instagram-login";
import { db } from "@/lib/db";
import { accessToken, dailyAnalytics, durationSeconds, myChannels, recentVideos } from "@/lib/google/youtube";
import { graphGet, isInstagramLoginToken } from "@/lib/meta/graph";

// Coleta métricas das contas (Facebook e Instagram) e guarda um registro por dia.
// A Meta muda e desativa métricas com frequência, então tudo aqui é tolerante:
// uma métrica que a API recusar é ignorada e as outras continuam.

const DAY = 86_400_000;
const BACKFILL_DAYS = 30; // primeira coleta: últimos 30 dias (limite do Instagram)
const REFRESH_DAYS = 3; // coletas seguintes: só os últimos dias
const MAX_POSTS = 50;
const SYNC_EVERY_MS = 6 * 3_600_000;
// Histórico longo ("Este ano"): tamanho máximo de cada pedido à Meta.
const IG_WINDOW_DAYS = 30; // Instagram aceita no máximo 30 dias por pedido
const FB_WINDOW_DAYS = 90; // Página do Facebook aceita até ~93 dias por pedido
const IG_FOLLOWERS_DAYS = 30; // novos seguidores do Instagram: a Meta só guarda 30 dias

type Series = { name: string; values?: { value: unknown; end_time: string }[]; total_value?: { value: unknown } };
type Daily = Partial<Record<"followers" | "reach" | "views" | "interactions" | "profileViews" | "followsGained" | "followsLost", number>>;

function num(v: unknown): number | undefined {
  if (typeof v === "number") return v;
  if (v && typeof v === "object") {
    // Algumas métricas vêm quebradas por tipo: { like: 3, love: 1 }.
    const total = Object.values(v).reduce<number>((a, b) => a + (typeof b === "number" ? b : 0), 0);
    return total;
  }
  return undefined;
}

// "end_time" da Meta marca o fim do dia; o valor é do dia anterior.
function dayFromEnd(endTime: string) {
  const d = new Date(new Date(endTime).getTime() - DAY);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function utcDay(d: Date) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

const unix = (d: Date) => String(Math.floor(d.getTime() / 1000));

// Métricas que a API recusou nesta execução do servidor, para não pedir de novo.
const rejected = new Set<string>();

// Limite de chamadas da Meta: não é culpa da métrica, então não marca como recusada.
const isRateLimit = (err: unknown) => /limit reached|too many calls|rate limit|limite de/i.test(err instanceof Error ? err.message : String(err));

// Executa em grupos pequenos, para não estourar o limite da Meta nem demorar demais.
async function inChunks<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn));
}

// Pede várias métricas de uma vez; se a API recusar, tenta uma a uma e lembra as inválidas.
// "scope" separa métricas de conta e de publicação (ex.: "ig-account", "fb-post").
async function insights(scope: string, path: string, metrics: string[], params: Record<string, string>, token: string) {
  const key = (m: string) => `${scope}|${m}|${params.metric_type ?? ""}`;
  const wanted = metrics.filter((m) => !rejected.has(key(m)));
  if (!wanted.length) return [] as Series[];
  try {
    const r = await graphGet<{ data: Series[] }>(path, { ...params, metric: wanted.join(","), access_token: token });
    return r.data ?? [];
  } catch (err) {
    if (isRateLimit(err)) throw err;
    if (wanted.length === 1) {
      rejected.add(key(wanted[0]));
      return [];
    }
    const out: Series[] = [];
    for (const m of wanted) {
      try {
        const r = await graphGet<{ data: Series[] }>(path, { ...params, metric: m, access_token: token });
        out.push(...(r.data ?? []));
      } catch (e) {
        if (isRateLimit(e)) throw e;
        rejected.add(key(m));
      }
    }
    return out;
  }
}

async function saveDaily(accountId: string, byDay: Map<number, Daily>) {
  for (const [t, values] of byDay) {
    const date = new Date(t);
    await db.accountMetric.upsert({
      where: { accountId_date: { accountId, date } },
      create: { accountId, date, ...values },
      update: values,
    });
  }
}

// Recalcula o total de seguidores dos dias anteriores a partir de ganhos e perdas,
// andando de "until" (dia com total conhecido) para trás até "since".
// Um total já guardado num dia vale mais que o calculado e vira o novo ponto de partida.
async function rebuildFollowers(accountId: string, since: Date, until: Date) {
  const rows = await db.accountMetric.findMany({ where: { accountId, date: { gte: since, lte: until } } });
  const byT = new Map(rows.map((r) => [r.date.getTime(), r]));
  let next = byT.get(until.getTime());
  let running = next?.followers ?? null;
  if (running === null || running === undefined) return;
  for (let t = until.getTime() - DAY; t >= since.getTime(); t -= DAY) {
    // O dia "until" costuma não ter ganhos/perdas ainda (dia em andamento): conta como sem mudança.
    const first = t === until.getTime() - DAY;
    if ((next?.followsGained == null || next?.followsLost == null) && !first) break;
    running -= (next?.followsGained ?? 0) - (next?.followsLost ?? 0);
    const row = byT.get(t);
    if (row?.followers != null) {
      running = row.followers;
    } else {
      const date = new Date(t);
      const saved = await db.accountMetric.upsert({
        where: { accountId_date: { accountId, date } },
        create: { accountId, date, followers: running },
        update: { followers: running },
      });
      byT.set(t, saved);
    }
    next = byT.get(t);
  }
}

function put(byDay: Map<number, Daily>, date: Date, field: keyof Daily, value: number | undefined) {
  if (value === undefined) return;
  const t = date.getTime();
  byDay.set(t, { ...byDay.get(t), [field]: value });
}

// ---------- Instagram ----------

async function igProfile(acc: SocialAccount, token: string) {
  const profile = await graphGet<{ followers_count?: number; media_count?: number }>(`/${acc.externalId}`, {
    fields: "followers_count,media_count",
    access_token: token,
  });
  const today = utcDay(new Date());
  await db.accountMetric.upsert({
    where: { accountId_date: { accountId: acc.id, date: today } },
    create: { accountId: acc.id, date: today, followers: profile.followers_count },
    update: { followers: profile.followers_count },
  });
}

// Números por dia entre "since" (inclusive) e "until" (exclusive), em pedidos de até 30 dias.
async function igDaily(acc: SocialAccount, token: string, since: Date, until: Date) {
  const id = acc.externalId;
  const today = utcDay(new Date());
  // Pedidos antigos usam outra "lista de recusadas", para não atrapalhar a coleta normal.
  const old = since.getTime() < today.getTime() - IG_FOLLOWERS_DAYS * DAY;
  const scope = old ? "ig-account-hist" : "ig-account";
  const byDay = new Map<number, Daily>();
  for (let ws = since.getTime(); ws < until.getTime(); ws += IG_WINDOW_DAYS * DAY) {
    const we = Math.min(ws + IG_WINDOW_DAYS * DAY, until.getTime());
    const recent = ws >= today.getTime() - IG_FOLLOWERS_DAYS * DAY;
    // Séries diárias (alcance e, nos últimos 30 dias, novos seguidores).
    const series = await insights(scope, `/${id}/insights`, recent ? ["reach", "follower_count"] : ["reach"], {
      period: "day",
      since: unix(new Date(ws)),
      until: unix(new Date(we)),
    }, token);
    for (const s of series) {
      for (const v of s.values ?? []) {
        const d = dayFromEnd(v.end_time);
        if (d.getTime() < ws || d.getTime() >= we) continue;
        put(byDay, d, s.name === "reach" ? "reach" : "followsGained", num(v.value));
      }
    }
  }
  // Métricas que só existem como total do período: pedimos dia a dia.
  const days: Date[] = [];
  for (let t = since.getTime(); t < until.getTime(); t += DAY) days.push(new Date(t));
  await inChunks(days, 5, async (d) => {
    const totals = await insights(scope, `/${id}/insights`, ["views", "total_interactions", "profile_views"], {
      period: "day",
      metric_type: "total_value",
      since: unix(d),
      until: unix(new Date(d.getTime() + DAY)),
    }, token);
    for (const s of totals) {
      const field = s.name === "views" ? "views" : s.name === "total_interactions" ? "interactions" : "profileViews";
      put(byDay, d, field, num(s.total_value?.value));
    }
  });
  await saveDaily(acc.id, byDay);
}

// Publicações e suas métricas. Sem "since": só as mais recentes. Com "since": todas desde essa data.
async function igMedia(acc: SocialAccount, token: string, since?: Date) {
  type Media = {
    id: string;
    caption?: string;
    media_type: string;
    media_product_type?: string;
    permalink?: string;
    timestamp: string;
    like_count?: number;
    comments_count?: number;
    thumbnail_url?: string;
    media_url?: string;
  };
  type Page = { data: Media[]; paging?: { next?: string } };
  const all: Media[] = [];
  let page: Page = await graphGet<Page>(`/${acc.externalId}/media`, {
    fields: "id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count,thumbnail_url,media_url",
    limit: String(MAX_POSTS),
    access_token: token,
  });
  for (;;) {
    const items = page.data ?? [];
    all.push(...items.filter((m) => !since || new Date(m.timestamp) >= since));
    const last = items[items.length - 1];
    if (!since || !page.paging?.next || !last || new Date(last.timestamp) < since) break;
    page = await graphGet<Page>(page.paging.next, {});
  }
  await inChunks(all, 5, async (m) => {
    const type =
      m.media_product_type === "REELS" ? "REEL" : m.media_type === "CAROUSEL_ALBUM" ? "CAROUSEL" : m.media_type === "VIDEO" ? "VIDEO" : "IMAGE";
    const ins = await insights(type === "REEL" ? "ig-reel" : "ig-post", `/${m.id}/insights`, ["reach", "views", "saved", "shares", "total_interactions"], {}, token);
    const val = (n: string) => num(ins.find((s) => s.name === n)?.values?.[0]?.value ?? ins.find((s) => s.name === n)?.total_value?.value);
    const data = {
      type,
      caption: m.caption ?? null,
      permalink: m.permalink ?? null,
      thumbnailUrl: m.thumbnail_url ?? m.media_url ?? null,
      publishedAt: new Date(m.timestamp),
      likes: m.like_count ?? null,
      comments: m.comments_count ?? null,
      reach: val("reach") ?? null,
      views: val("views") ?? null,
      saves: val("saved") ?? null,
      shares: val("shares") ?? null,
      interactions: val("total_interactions") ?? (m.like_count ?? 0) + (m.comments_count ?? 0),
    };
    await db.contentItem.upsert({
      where: { accountId_externalId: { accountId: acc.id, externalId: m.id } },
      create: { accountId: acc.id, externalId: m.id, ...data },
      update: data,
    });
  });
}

async function syncInstagram(acc: SocialAccount, token: string, days: number) {
  const today = utcDay(new Date());
  await igProfile(acc, token);
  await igDaily(acc, token, new Date(today.getTime() - days * DAY), today);
  await igMedia(acc, token);
}

// ---------- Facebook ----------

async function fbProfile(acc: SocialAccount, token: string) {
  const page = await graphGet<{ followers_count?: number; fan_count?: number }>(`/${acc.externalId}`, {
    fields: "followers_count,fan_count",
    access_token: token,
  });
  const followers = page.followers_count ?? page.fan_count;
  const today = utcDay(new Date());
  await db.accountMetric.upsert({
    where: { accountId_date: { accountId: acc.id, date: today } },
    create: { accountId: acc.id, date: today, followers },
    update: { followers },
  });
}

const FB_FIELDS: Record<string, keyof Daily> = {
  page_media_view: "views",
  page_total_media_view_unique: "reach",
  page_impressions_unique: "reach",
  page_post_engagements: "interactions",
  page_views_total: "profileViews",
  page_daily_follows_unique: "followsGained",
  page_daily_unfollows_unique: "followsLost",
};

// Números por dia entre "since" (inclusive) e "until" (exclusive), em pedidos de até 90 dias.
async function fbDaily(acc: SocialAccount, token: string, since: Date, until: Date) {
  const byDay = new Map<number, Daily>();
  for (let ws = since.getTime(); ws < until.getTime(); ws += FB_WINDOW_DAYS * DAY) {
    const we = Math.min(ws + FB_WINDOW_DAYS * DAY, until.getTime());
    const series = await insights("fb-account", `/${acc.externalId}/insights`, Object.keys(FB_FIELDS), {
      period: "day",
      since: unix(new Date(ws)),
      until: unix(new Date(we)),
    }, token);
    // page_total_media_view_unique (atual) tem prioridade sobre page_impressions_unique (antiga).
    const legacy = (x: Series) => (x.name === "page_impressions_unique" ? 0 : 1);
    series.sort((a, b) => legacy(a) - legacy(b));
    for (const s of series) {
      const field = FB_FIELDS[s.name];
      if (!field) continue;
      for (const v of s.values ?? []) {
        const d = dayFromEnd(v.end_time);
        if (d.getTime() < ws || d.getTime() >= we) continue;
        put(byDay, d, field, num(v.value));
      }
    }
  }
  await saveDaily(acc.id, byDay);
  // Reconstrói o total de seguidores dos dias anteriores a partir de ganhos e perdas.
  await rebuildFollowers(acc.id, since, until);
}

async function fbPosts(acc: SocialAccount, token: string, since?: Date) {
  type FbPost = {
    id: string;
    message?: string;
    created_time: string;
    permalink_url?: string;
    full_picture?: string;
    status_type?: string;
    shares?: { count: number };
    reactions?: { summary?: { total_count: number } };
    comments?: { summary?: { total_count: number } };
  };
  type Page = { data: FbPost[]; paging?: { next?: string } };
  const all: FbPost[] = [];
  let page = await graphGet<Page>(`/${acc.externalId}/published_posts`, {
    fields:
      "id,message,created_time,permalink_url,full_picture,status_type,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)",
    limit: String(MAX_POSTS),
    ...(since ? { since: unix(since) } : {}),
    access_token: token,
  });
  for (;;) {
    const items = page.data ?? [];
    all.push(...items.filter((p) => !since || new Date(p.created_time) >= since));
    const last = items[items.length - 1];
    if (!since || !page.paging?.next || !last || new Date(last.created_time) < since) break;
    page = await graphGet<Page>(page.paging.next, {});
  }
  await inChunks(all, 5, async (p) => {
    const ins = await insights("fb-post", `/${p.id}/insights`, ["post_total_media_view_unique", "post_impressions_unique", "post_media_view", "post_clicks"], {}, token);
    const val = (n: string) => num(ins.find((s) => s.name === n)?.values?.[0]?.value);
    const likes = p.reactions?.summary?.total_count;
    const comments = p.comments?.summary?.total_count;
    const shares = p.shares?.count;
    const data = {
      type: p.status_type === "added_video" ? "VIDEO" : "POST",
      caption: p.message ?? null,
      permalink: p.permalink_url ?? null,
      thumbnailUrl: p.full_picture ?? null,
      publishedAt: new Date(p.created_time),
      likes: likes ?? null,
      comments: comments ?? null,
      shares: shares ?? null,
      reach: val("post_total_media_view_unique") ?? val("post_impressions_unique") ?? null,
      views: val("post_media_view") ?? null,
      interactions: (likes ?? 0) + (comments ?? 0) + (shares ?? 0) + (val("post_clicks") ?? 0),
    };
    await db.contentItem.upsert({
      where: { accountId_externalId: { accountId: acc.id, externalId: p.id } },
      create: { accountId: acc.id, externalId: p.id, ...data },
      update: data,
    });
  });
}

async function syncFacebook(acc: SocialAccount, token: string, days: number) {
  const today = utcDay(new Date());
  await fbProfile(acc, token);
  await fbDaily(acc, token, new Date(today.getTime() - days * DAY), today);
  await fbPosts(acc, token);
}

// ---------- YouTube ----------

async function syncYouTube(acc: SocialAccount, refreshToken: string, days: number, opts: { posts?: boolean } = {}) {
  const token = await accessToken(refreshToken);
  const today = utcDay(new Date());
  const channel = (await myChannels(token)).find((c) => c.id === acc.externalId);
  if (!channel) throw new Error("Canal não encontrado nesta conta Google");
  const followers = channel.statistics?.hiddenSubscriberCount ? undefined : Number(channel.statistics?.subscriberCount ?? NaN);
  const subs = Number.isFinite(followers) ? followers : undefined;
  await db.accountMetric.upsert({
    where: { accountId_date: { accountId: acc.id, date: today } },
    create: { accountId: acc.id, date: today, followers: subs },
    update: { followers: subs },
  });

  // Por dia (Analytics). Se a API de Analytics não estiver ativada, segue só com os vídeos.
  const byDay = new Map<number, Daily>();
  const since = new Date(today.getTime() - days * DAY);
  let analyticsError: string | null = null;
  try {
    const rows = await dailyAnalytics(token, since.toISOString().slice(0, 10), today.toISOString().slice(0, 10));
    for (const r of rows) {
      const d = new Date(`${r.day}T00:00:00Z`);
      put(byDay, d, "views", r.views);
      put(byDay, d, "interactions", r.likes + r.comments + r.shares);
      put(byDay, d, "followsGained", r.gained);
      put(byDay, d, "followsLost", r.lost);
    }
    // Reconstrói inscritos dos dias anteriores a partir de ganhos e perdas.
    if (subs !== undefined) {
      let running = subs;
      for (let i = 1; i <= days; i++) {
        const t = today.getTime() - i * DAY;
        const next = byDay.get(t + DAY);
        if (i > 1) running -= (next?.followsGained ?? 0) - (next?.followsLost ?? 0);
        const existing = await db.accountMetric.findUnique({ where: { accountId_date: { accountId: acc.id, date: new Date(t) } } });
        if (existing?.followers == null) put(byDay, new Date(t), "followers", running);
      }
    }
  } catch (err) {
    analyticsError = err instanceof Error ? err.message : String(err);
  }
  await saveDaily(acc.id, byDay);

  const uploads = channel.contentDetails?.relatedPlaylists?.uploads ?? acc.parentExternalId;
  if (uploads && opts.posts !== false) {
    for (const v of await recentVideos(uploads, token)) {
      const likes = v.statistics?.likeCount ? Number(v.statistics.likeCount) : null;
      const comments = v.statistics?.commentCount ? Number(v.statistics.commentCount) : null;
      const thumbs = v.snippet.thumbnails ?? {};
      const data = {
        type: durationSeconds(v.contentDetails?.duration) <= 180 ? "SHORT" : "VIDEO",
        caption: v.snippet.title,
        permalink: `https://www.youtube.com/watch?v=${v.id}`,
        thumbnailUrl: (thumbs.medium ?? thumbs.default ?? Object.values(thumbs)[0])?.url ?? null,
        publishedAt: new Date(v.snippet.publishedAt),
        likes,
        comments,
        views: v.statistics?.viewCount ? Number(v.statistics.viewCount) : null,
        interactions: (likes ?? 0) + (comments ?? 0),
      };
      await db.contentItem.upsert({
        where: { accountId_externalId: { accountId: acc.id, externalId: v.id } },
        create: { accountId: acc.id, externalId: v.id, ...data },
        update: data,
      });
    }
  }
  if (analyticsError) throw new Error(`Inscritos e vídeos atualizados, mas faltam os números por dia: ${analyticsError}`);
}

// ---------- Entrada ----------

export async function syncAccount(accountId: string) {
  const acc = await db.socialAccount.findUnique({ where: { id: accountId } });
  if (!acc) return;
  const token = decrypt(acc.accessToken);
  const days = acc.metricsSyncedAt ? REFRESH_DAYS : BACKFILL_DAYS;
  try {
    if (acc.network === "INSTAGRAM") await syncInstagram(acc, token, days);
    else if (acc.network === "YOUTUBE") await syncYouTube(acc, token, days);
    else await syncFacebook(acc, token, days);
    await db.socialAccount.update({ where: { id: acc.id }, data: { metricsSyncedAt: new Date(), metricsError: null } });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[métricas] ${acc.name}:`, msg);
    await db.socialAccount.update({ where: { id: acc.id }, data: { metricsError: msg.slice(0, 500) } });
  }
}

export async function syncBrand(brandId: string) {
  const accounts = await db.socialAccount.findMany({ where: { brandId }, select: { id: true } });
  for (const a of accounts) await syncAccount(a.id);
}

// ---------- Histórico longo ("Este ano") ----------
// Busca em etapas, da data mais recente para a mais antiga, e guarda até onde chegou
// (historyFrom). Se o servidor reiniciar ou a Meta limitar as chamadas, continua depois
// de onde parou, pelo agendador.

const historyRunning = new Set<string>();

export function yearStart(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
}

async function historyStep(accountId: string): Promise<boolean> {
  const acc = await db.socialAccount.findUnique({ where: { id: accountId } });
  if (!acc?.historyWanted) return false;
  const wanted = utcDay(acc.historyWanted);
  if (acc.historyFrom && acc.historyFrom.getTime() <= wanted.getTime()) return false;
  const token = decrypt(acc.accessToken);
  const today = utcDay(new Date());

  if (acc.network === "YOUTUBE") {
    // O YouTube Analytics entrega o período inteiro de uma vez.
    const days = Math.round((today.getTime() - wanted.getTime()) / DAY);
    await syncYouTube(acc, token, days, { posts: false });
    await db.socialAccount.update({ where: { id: acc.id }, data: { historyFrom: wanted } });
    return false;
  }

  if (!acc.historyFrom) {
    // 1ª etapa: total de hoje e todas as publicações desde a data pedida.
    if (acc.network === "INSTAGRAM") {
      await igProfile(acc, token);
      await igMedia(acc, token, wanted);
    } else {
      await fbProfile(acc, token);
      await fbPosts(acc, token, wanted);
    }
    await db.socialAccount.update({ where: { id: acc.id }, data: { historyFrom: today } });
    return true;
  }

  // Etapas seguintes: um bloco de dias por vez, voltando no tempo.
  const end = utcDay(acc.historyFrom);
  const windowDays = acc.network === "INSTAGRAM" ? IG_WINDOW_DAYS : FB_WINDOW_DAYS;
  const start = new Date(Math.max(wanted.getTime(), end.getTime() - windowDays * DAY));
  if (acc.network === "INSTAGRAM") await igDaily(acc, token, start, end);
  // No Facebook, fbDaily liga o bloco novo ao já guardado (seguidores do dia "end" vêm do bloco anterior).
  else await fbDaily(acc, token, start, end);
  await db.socialAccount.update({ where: { id: acc.id }, data: { historyFrom: start } });
  return start.getTime() > wanted.getTime();
}

export async function runHistory(accountId: string) {
  if (historyRunning.has(accountId)) return;
  historyRunning.add(accountId);
  try {
    while (await historyStep(accountId)) {
      /* próxima etapa */
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const acc = await db.socialAccount.findUnique({ where: { id: accountId }, select: { name: true } });
    console.error(`[histórico] ${acc?.name}:`, msg);
    // Limite de chamadas: só espera e o agendador continua depois, sem mostrar erro.
    if (!isRateLimit(err)) {
      await db.socialAccount.update({ where: { id: accountId }, data: { metricsError: `Histórico do ano: ${msg}`.slice(0, 500) } });
    }
  } finally {
    historyRunning.delete(accountId);
  }
}

export function isHistoryRunning(accountId: string) {
  return historyRunning.has(accountId);
}

// Pede o histórico desde "from" para as contas da marca e começa a buscar em segundo plano.
export async function requestHistory(brandId: string, from: Date) {
  const accounts = await db.socialAccount.findMany({ where: { brandId } });
  const pending: string[] = [];
  for (const a of accounts) {
    const wanted = a.historyWanted && a.historyWanted <= from ? a.historyWanted : from;
    if (a.historyFrom && a.historyFrom <= wanted) continue;
    await db.socialAccount.update({ where: { id: a.id }, data: { historyWanted: wanted, metricsError: null } });
    pending.push(a.id);
  }
  // Não espera: pode levar alguns minutos. A tela mostra o andamento.
  void (async () => {
    for (const id of pending) await runHistory(id);
  })();
  return pending.length;
}

async function continueHistories() {
  const accounts = await db.socialAccount.findMany({ where: { historyWanted: { not: null } } });
  for (const a of accounts) {
    if (a.historyFrom && a.historyWanted && a.historyFrom <= a.historyWanted) continue;
    await runHistory(a.id);
  }
}

// Chamado pelo agendador: atualiza contas sem coleta nas últimas 6 horas
// e continua históricos longos que ficaram pela metade.
// Tokens do login do Instagram valem 60 dias: renova antes de vencer.
async function refreshInstagramTokens() {
  const soon = new Date(Date.now() + IG_REFRESH_BEFORE_MS);
  const accounts = await db.socialAccount.findMany({
    where: { network: "INSTAGRAM", parentExternalId: null, tokenExpiresAt: { not: null, lt: soon } },
  });
  for (const acc of accounts) {
    // Só tokens do login do Instagram ("IG...") se renovam assim.
    if (!isInstagramLoginToken(decrypt(acc.accessToken))) continue;
    try {
      const r = await refreshInstagramToken(decrypt(acc.accessToken));
      if (!r.access_token) throw new Error("resposta sem token");
      await db.socialAccount.update({
        where: { id: acc.id },
        data: {
          accessToken: encrypt(r.access_token),
          tokenExpiresAt: new Date(Date.now() + (r.expires_in ?? 60 * 24 * 3600) * 1000),
        },
      });
    } catch (err) {
      console.error(`[instagram] não foi possível renovar o acesso de ${acc.name}:`, err);
    }
  }
}

export async function syncStaleAccounts() {
  await refreshInstagramTokens().catch((err) => console.error("[instagram]", err));
  const stale = await db.socialAccount.findMany({
    where: { OR: [{ metricsSyncedAt: null }, { metricsSyncedAt: { lt: new Date(Date.now() - SYNC_EVERY_MS) } }] },
    select: { id: true },
  });
  for (const a of stale) await syncAccount(a.id);
  await continueHistories();
}
