import "server-only";
import type { Network } from "@prisma/client";
import { db } from "@/lib/db";

const DAY = 86_400_000;
export const PERIODS = [7, 30, 90] as const;
export type SortKey = "interactions" | "views" | "reach";

const iso = (d: Date) => d.toISOString().slice(0, 10);

export function periodDays(endKey: string, days: number) {
  const end = new Date(`${endKey}T00:00:00Z`).getTime();
  return Array.from({ length: days }, (_, i) => iso(new Date(end - (days - 1 - i) * DAY)));
}

export async function loadOverview(brandId: string, days: number, net: Network | null, sort: SortKey) {
  const accounts = await db.socialAccount.findMany({
    where: { brandId, ...(net ? { network: net } : {}) },
    orderBy: [{ network: "asc" }, { name: "asc" }],
  });
  const ids = accounts.map((a) => a.id);
  const allNetworks = (
    await db.socialAccount.findMany({ where: { brandId }, distinct: ["network"], select: { network: true }, orderBy: { network: "asc" } })
  ).map((a) => a.network);
  const todayKey = iso(new Date());
  const keys = periodDays(todayKey, days);
  const prevKeys = periodDays(iso(new Date(new Date(`${keys[0]}T00:00:00Z`).getTime() - DAY)), days);
  const from = new Date(`${prevKeys[0]}T00:00:00Z`);
  const start = new Date(`${keys[0]}T00:00:00Z`);

  const metrics = await db.accountMetric.findMany({
    where: { accountId: { in: ids }, date: { gte: new Date(from.getTime() - 7 * DAY) } },
    orderBy: { date: "asc" },
  });
  const contents = await db.contentItem.findMany({
    where: { accountId: { in: ids }, publishedAt: { gte: from } },
    orderBy: { publishedAt: "desc" },
  });

  const networks = [...new Set(accounts.map((a) => a.network))];
  const netOf = new Map(accounts.map((a) => [a.id, a.network]));

  // Soma por rede e por dia.
  type Field = "views" | "reach" | "interactions";
  const byNetDay = (field: Field, dayKeys: string[]) =>
    Object.fromEntries(
      networks.map((n) => [
        n,
        dayKeys.map((k) => {
          const rows = metrics.filter((m) => netOf.get(m.accountId) === n && iso(m.date) === k && m[field] !== null);
          return rows.length ? rows.reduce((a, m) => a + (m[field] ?? 0), 0) : null;
        }),
      ]),
    ) as Record<Network, (number | null)[]>;

  // Seguidores: último valor conhecido de cada conta, carregado para frente.
  const followersSeries = (dayKeys: string[]) => {
    const out = Object.fromEntries(networks.map((n) => [n, dayKeys.map(() => null as number | null)])) as Record<Network, (number | null)[]>;
    for (const a of accounts) {
      const rows = metrics.filter((m) => m.accountId === a.id && m.followers !== null);
      let last: number | null = null;
      let j = 0;
      dayKeys.forEach((k, i) => {
        while (j < rows.length && iso(rows[j].date) <= k) last = rows[j++].followers;
        if (last !== null) out[a.network][i] = (out[a.network][i] ?? 0) + last;
      });
    }
    return out;
  };

  const postsSeries = (dayKeys: string[]) =>
    Object.fromEntries(
      networks.map((n) => [n, dayKeys.map((k) => contents.filter((c) => netOf.get(c.accountId) === n && iso(c.publishedAt) === k).length)]),
    ) as Record<Network, number[]>;

  const sum = (arr: (number | null)[]) => (arr.some((v) => v !== null) ? arr.reduce<number>((a, v) => a + (v ?? 0), 0) : null);
  const total = (rec: Record<string, (number | null)[]>) => {
    const vals = Object.values(rec).map(sum).filter((v): v is number => v !== null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) : null;
  };
  const lastOf = (arr: (number | null)[]) => [...arr].reverse().find((v) => v !== null) ?? null;
  const firstOf = (arr: (number | null)[]) => arr.find((v) => v !== null) ?? null;

  const followers = followersSeries(keys);
  const prevFollowers = followersSeries(prevKeys);
  const followersNow = networks.reduce<number | null>((a, n) => (lastOf(followers[n]) === null ? a : (a ?? 0) + lastOf(followers[n])!), null);
  const followersStart = networks.reduce<number | null>((a, n) => (firstOf(followers[n]) === null ? a : (a ?? 0) + firstOf(followers[n])!), null);
  const prevGrowth = networks.reduce<number | null>((a, n) => {
    const f = firstOf(prevFollowers[n]);
    const l = lastOf(prevFollowers[n]);
    return f === null || l === null ? a : (a ?? 0) + (l - f);
  }, null);

  const views = byNetDay("views", keys);
  const interactions = byNetDay("interactions", keys);
  const posts = postsSeries(keys);
  const inPeriod = contents.filter((c) => c.publishedAt >= start);

  // Interações das contas: se a rede não informar por dia, usa a soma das publicações.
  const interactionsTotal = total(interactions) ?? (inPeriod.length ? inPeriod.reduce((a, c) => a + (c.interactions ?? 0), 0) : null);
  const prevContents = contents.filter((c) => c.publishedAt < start);
  const prevInteractions =
    total(byNetDay("interactions", prevKeys)) ?? (prevContents.length ? prevContents.reduce((a, c) => a + (c.interactions ?? 0), 0) : null);

  // Só compara com o período anterior se já houver histórico guardado desde o começo dele.
  const earliest = metrics.find((m) => m.views !== null || m.interactions !== null || m.reach !== null)?.date;
  const canCompare = !!earliest && earliest.getTime() <= from.getTime();
  const prevOr = (v: number | null) => (canCompare ? v : null);

  const top = [...inPeriod].sort((a, b) => (b[sort] ?? -1) - (a[sort] ?? -1)).slice(0, 10);

  const perNet = (rec: Record<string, (number | null)[]>, agg: (a: (number | null)[]) => number | null) =>
    networks.map((n) => ({ network: n, value: agg(rec[n]) }));

  return {
    accounts,
    networks,
    allNetworks,
    keys,
    hasData: metrics.length > 0 || contents.length > 0,
    lastSync: accounts.reduce<Date | null>((a, x) => (x.metricsSyncedAt && (!a || x.metricsSyncedAt > a) ? x.metricsSyncedAt : a), null),
    kpis: {
      followers: {
        value: followersNow,
        delta: followersNow !== null && followersStart !== null ? followersNow - followersStart : null,
        prevDelta: prevOr(prevGrowth),
        perNet: perNet(followers, lastOf),
      },
      views: { value: total(views), prev: prevOr(total(byNetDay("views", prevKeys))), perNet: perNet(views, sum) },
      interactions: { value: interactionsTotal, prev: prevOr(prevInteractions), perNet: perNet(interactions, sum) },
      posts: { value: inPeriod.length, prev: canCompare ? prevContents.length : null, perNet: perNet(posts, sum) },
    },
    series: { followers, views, interactions, posts },
    top,
    netOf,
  };
}
