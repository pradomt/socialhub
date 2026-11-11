import "server-only";
import type { SocialAccount } from "@prisma/client";
import { decrypt } from "@/lib/crypto";
import { db } from "@/lib/db";
import { graphGet } from "@/lib/meta/graph";

// Coleta métricas das contas (Facebook e Instagram) e guarda um registro por dia.
// A Meta muda e desativa métricas com frequência, então tudo aqui é tolerante:
// uma métrica que a API recusar é ignorada e as outras continuam.

const DAY = 86_400_000;
const BACKFILL_DAYS = 30; // primeira coleta: últimos 30 dias (limite do Instagram)
const REFRESH_DAYS = 3; // coletas seguintes: só os últimos dias
const MAX_POSTS = 50;
const SYNC_EVERY_MS = 6 * 3_600_000;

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

// Pede várias métricas de uma vez; se a API recusar, tenta uma a uma e lembra as inválidas.
// "scope" separa métricas de conta e de publicação (ex.: "ig-account", "fb-post").
async function insights(scope: string, path: string, metrics: string[], params: Record<string, string>, token: string) {
  const key = (m: string) => `${scope}|${m}|${params.metric_type ?? ""}`;
  const wanted = metrics.filter((m) => !rejected.has(key(m)));
  if (!wanted.length) return [] as Series[];
  try {
    const r = await graphGet<{ data: Series[] }>(path, { ...params, metric: wanted.join(","), access_token: token });
    return r.data ?? [];
  } catch {
    if (wanted.length === 1) {
      rejected.add(key(wanted[0]));
      return [];
    }
    const out: Series[] = [];
    for (const m of wanted) {
      try {
        const r = await graphGet<{ data: Series[] }>(path, { ...params, metric: m, access_token: token });
        out.push(...(r.data ?? []));
      } catch {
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

function put(byDay: Map<number, Daily>, date: Date, field: keyof Daily, value: number | undefined) {
  if (value === undefined) return;
  const t = date.getTime();
  byDay.set(t, { ...byDay.get(t), [field]: value });
}

// ---------- Instagram ----------

async function syncInstagram(acc: SocialAccount, token: string, days: number) {
  const id = acc.externalId;
  const today = utcDay(new Date());
  const profile = await graphGet<{ followers_count?: number; media_count?: number }>(`/${id}`, {
    fields: "followers_count,media_count",
    access_token: token,
  });
  await db.accountMetric.upsert({
    where: { accountId_date: { accountId: acc.id, date: today } },
    create: { accountId: acc.id, date: today, followers: profile.followers_count },
    update: { followers: profile.followers_count },
  });

  const byDay = new Map<number, Daily>();
  const since = new Date(today.getTime() - days * DAY);
  // Séries diárias (alcance e novos seguidores).
  const series = await insights("ig-account", `/${id}/insights`, ["reach", "follower_count"], {
    period: "day",
    since: unix(since),
    until: unix(today),
  }, token);
  for (const s of series) {
    for (const v of s.values ?? []) {
      put(byDay, dayFromEnd(v.end_time), s.name === "reach" ? "reach" : "followsGained", num(v.value));
    }
  }
  // Métricas que só existem como total do período: pedimos dia a dia.
  for (let i = days; i >= 1; i--) {
    const d = new Date(today.getTime() - i * DAY);
    const totals = await insights("ig-account", `/${id}/insights`, ["views", "total_interactions", "profile_views"], {
      period: "day",
      metric_type: "total_value",
      since: unix(d),
      until: unix(new Date(d.getTime() + DAY)),
    }, token);
    for (const s of totals) {
      const field = s.name === "views" ? "views" : s.name === "total_interactions" ? "interactions" : "profileViews";
      put(byDay, d, field, num(s.total_value?.value));
    }
  }
  await saveDaily(acc.id, byDay);

  // Publicações recentes e suas métricas.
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
  const media = await graphGet<{ data: Media[] }>(`/${id}/media`, {
    fields: "id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count,thumbnail_url,media_url",
    limit: String(MAX_POSTS),
    access_token: token,
  });
  for (const m of media.data ?? []) {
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
  }
}

// ---------- Facebook ----------

async function syncFacebook(acc: SocialAccount, token: string, days: number) {
  const id = acc.externalId;
  const today = utcDay(new Date());
  const page = await graphGet<{ followers_count?: number; fan_count?: number }>(`/${id}`, {
    fields: "followers_count,fan_count",
    access_token: token,
  });
  const followers = page.followers_count ?? page.fan_count;
  await db.accountMetric.upsert({
    where: { accountId_date: { accountId: acc.id, date: today } },
    create: { accountId: acc.id, date: today, followers },
    update: { followers },
  });

  const byDay = new Map<number, Daily>();
  const since = new Date(today.getTime() - days * DAY);
  const fields: Record<string, keyof Daily> = {
    page_media_view: "views",
    page_total_media_view_unique: "reach",
    page_impressions_unique: "reach",
    page_post_engagements: "interactions",
    page_views_total: "profileViews",
    page_daily_follows_unique: "followsGained",
    page_daily_unfollows_unique: "followsLost",
  };
  const series = await insights("fb-account", `/${id}/insights`, Object.keys(fields), {
    period: "day",
    since: unix(since),
    until: unix(today),
  }, token);
  // page_total_media_view_unique (atual) tem prioridade sobre page_impressions_unique (antiga).
  const old = (x: Series) => (x.name === "page_impressions_unique" ? 0 : 1);
  series.sort((a, b) => old(a) - old(b));
  for (const s of series) {
    const field = fields[s.name];
    if (!field) continue;
    for (const v of s.values ?? []) put(byDay, dayFromEnd(v.end_time), field, num(v.value));
  }
  // Reconstrói o total de seguidores dos dias anteriores a partir de ganhos e perdas.
  if (followers !== undefined) {
    const known = await db.accountMetric.findMany({
      where: { accountId: acc.id, date: { gte: since }, followers: { not: null } },
      select: { date: true },
    });
    const hasReal = new Set(known.map((k) => k.date.getTime()));
    let running = followers;
    for (let i = 1; i <= days; i++) {
      const t = today.getTime() - i * DAY;
      if (i > 1) {
        const next = byDay.get(t + DAY);
        if (next?.followsGained === undefined || next.followsLost === undefined) break;
        running -= next.followsGained - next.followsLost;
      }
      if (!hasReal.has(t)) put(byDay, new Date(t), "followers", running);
    }
  }
  await saveDaily(acc.id, byDay);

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
  const posts = await graphGet<{ data: FbPost[] }>(`/${id}/published_posts`, {
    fields:
      "id,message,created_time,permalink_url,full_picture,status_type,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)",
    limit: String(MAX_POSTS),
    access_token: token,
  });
  for (const p of posts.data ?? []) {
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
  }
}

// ---------- Entrada ----------

export async function syncAccount(accountId: string) {
  const acc = await db.socialAccount.findUnique({ where: { id: accountId } });
  if (!acc) return;
  const token = decrypt(acc.accessToken);
  const days = acc.metricsSyncedAt ? REFRESH_DAYS : BACKFILL_DAYS;
  try {
    if (acc.network === "INSTAGRAM") await syncInstagram(acc, token, days);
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

// Chamado pelo agendador: atualiza contas sem coleta nas últimas 6 horas.
export async function syncStaleAccounts() {
  const stale = await db.socialAccount.findMany({
    where: { OR: [{ metricsSyncedAt: null }, { metricsSyncedAt: { lt: new Date(Date.now() - SYNC_EVERY_MS) } }] },
    select: { id: true },
  });
  for (const a of stale) await syncAccount(a.id);
}
