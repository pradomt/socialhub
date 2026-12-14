import type { Network } from "@prisma/client";
import Link from "next/link";
import { requireBrand } from "@/lib/access";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { AccountAvatar, NET_COLOR, networkLabel } from "../ui";
import { DailyChart, type ChartSeries } from "./chart";
import { yearStart } from "@/lib/metrics";
import { PERIODS, loadOverview, parsePeriod, type SortKey } from "./data";
import { AutoReload, RefreshButton, YearButton } from "./refresh";

type SP = { days?: string; net?: string; sort?: string };

const TYPE_LABEL: Record<string, string> = {
  POST: "Post",
  IMAGE: "Foto",
  CAROUSEL: "Carrossel",
  VIDEO: "Vídeo",
  SHORT: "Short",
  REEL: "Reel",
  STORY: "Story",
};

const fmt = (n: number | null | undefined) => (n === null || n === undefined ? "–" : n.toLocaleString("pt-BR"));

const dm = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;

function Delta({ value, prev, absolute, late }: { value: number | null; prev: number | null; absolute?: number | null; late?: string | null }) {
  if (absolute !== undefined) {
    if (absolute === null) return null;
    const cls = absolute > 0 ? "text-green-700" : absolute < 0 ? "text-red-700" : "text-slate-500";
    return (
      <>
        <span className={`text-xs font-medium ${cls}`}>
          {absolute > 0 ? "▲ +" : absolute < 0 ? "▼ " : ""}
          {fmt(absolute)} no período
        </span>
        {late && <span className="block text-xs text-slate-400">{late}</span>}
      </>
    );
  }
  if (value === null || prev === null) return <span className="text-xs text-slate-400" title="A comparação aparece quando houver histórico guardado do período anterior">sem histórico para comparar</span>;
  if (prev === 0) return <span className="text-xs text-slate-400">período anterior: 0</span>;
  const pct = ((value - prev) / prev) * 100;
  const cls = pct > 0 ? "text-green-700" : pct < 0 ? "text-red-700" : "text-slate-500";
  return (
    <span className={`text-xs font-medium ${cls}`} title={`Período anterior: ${fmt(prev)}`}>
      {pct > 0 ? "▲" : pct < 0 ? "▼" : ""} {Math.abs(pct).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% vs anterior
    </span>
  );
}

function Legend({ networks }: { networks: Network[] }) {
  if (networks.length < 2) return null;
  return (
    <div className="flex gap-3 text-xs text-slate-600">
      {networks.map((n) => (
        <span key={n} className="flex items-center gap-1.5">
          <span className="h-2 w-3 rounded-sm" style={{ background: NET_COLOR[n] }} />
          {networkLabel(n)}
        </span>
      ))}
    </div>
  );
}

export default async function OverviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ brandId: string }>;
  searchParams: Promise<SP>;
}) {
  const { brandId } = await params;
  const sp = await searchParams;
  const { brand } = await requireBrand(brandId);
  const period = parsePeriod(sp.days);
  const days = String(period);
  const net = sp.net === "FACEBOOK" || sp.net === "INSTAGRAM" || sp.net === "YOUTUBE" ? (sp.net as Network) : null;
  const sort: SortKey = sp.sort === "views" || sp.sort === "reach" ? sp.sort : "interactions";
  const base = `/dashboard/brands/${brandId}/overview`;
  const href = (p: Partial<SP>) => {
    const q = new URLSearchParams();
    const merged = { days, net: net ?? "", sort, ...p };
    for (const [k, v] of Object.entries(merged)) if (v) q.set(k, v);
    return `${base}?${q}`;
  };

  const data = await loadOverview(brandId, period, net, sort);
  const tz = brand.timezone;
  const now = new Date();
  const [upcoming, failed] = await Promise.all([
    db.post.findMany({
      where: { brandId, status: "SCHEDULED", scheduledAt: { gte: now } },
      orderBy: { scheduledAt: "asc" },
      take: 5,
      include: { targets: { include: { account: true } } },
    }),
    db.post.findMany({
      where: { brandId, status: "FAILED" },
      orderBy: { updatedAt: "desc" },
      take: 5,
    }),
  ]);
  const accountIssues = data.accounts.filter((a) => a.metricsError);

  // "Este ano": situação da busca do histórico desde 1º de janeiro, por conta.
  const jan1 = yearStart();
  const year = jan1.getUTCFullYear();
  const history = data.accounts.map((a) => {
    const asked = !!a.historyWanted && a.historyWanted.getTime() <= jan1.getTime();
    const done = asked && !!a.historyFrom && a.historyFrom.getTime() <= a.historyWanted!.getTime();
    return { account: a, state: done ? "done" : asked ? "running" : "missing" } as const;
  });
  const historyMissing = history.some((h) => h.state === "missing");
  const historyRunning = history.filter((h) => h.state === "running");
  const hasInstagram = data.networks.includes("INSTAGRAM");

  if (!data.accounts.length) {
    return (
      <div className="rounded-xl border bg-white p-8 text-center">
        <p className="text-slate-700">Conecte uma conta para ver o resumo da marca.</p>
        <Link href={`/dashboard/brands/${brandId}/accounts`} className="mt-3 inline-block text-sm font-medium text-indigo-700 hover:underline">
          Conectar contas →
        </Link>
      </div>
    );
  }

  const chartSeries = (rec: Record<string, (number | null)[]>): ChartSeries[] =>
    data.networks.map((n) => ({ name: networkLabel(n), color: NET_COLOR[n], values: rec[n] }));
  const k = data.kpis;
  const cards = [
    {
      label: "Seguidores",
      value: k.followers.value,
      delta: (
        <Delta
          value={null}
          prev={null}
          absolute={k.followers.delta}
          late={
            data.lateFollowers.length
              ? data.lateFollowers.map((f) => `${networkLabel(f.network)}: só há dados desde ${dm(f.date!)}`).join(" · ")
              : null
          }
        />
      ),
      perNet: k.followers.perNet,
      // Seguidores: mostra "início → agora" por rede.
      startPerNet: k.followers.startPerNet,
    },
    { label: "Visualizações", value: k.views.value, delta: <Delta value={k.views.value} prev={k.views.prev} />, perNet: k.views.perNet },
    { label: "Interações", value: k.interactions.value, delta: <Delta value={k.interactions.value} prev={k.interactions.prev} />, perNet: k.interactions.perNet },
    { label: "Publicações", value: k.posts.value, delta: <Delta value={k.posts.value} prev={k.posts.prev} />, perNet: k.posts.perNet },
  ];
  const charts = [
    { title: "Seguidores", series: chartSeries(data.series.followers), kind: "line" as const, zeroBased: false },
    { title: "Visualizações por dia", series: chartSeries(data.series.views), kind: "line" as const },
    { title: "Interações por dia", series: chartSeries(data.series.interactions), kind: "line" as const },
    { title: "Publicações por dia", series: chartSeries(data.series.posts), kind: "bar" as const },
  ];

  const pill = (active: boolean) =>
    `rounded-md px-3 py-1 text-sm ${active ? "bg-white font-medium text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`;

  return (
    <div className="space-y-6">
      {/* Filtros */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-lg bg-slate-100 p-1">
          {PERIODS.map((p) => (
            <Link key={p} href={href({ days: String(p) })} className={pill(p === period)}>
              {p} dias
            </Link>
          ))}
          <Link href={href({ days: "ano" })} className={pill(period === "ano")} title={`De 01/01/${year} até hoje`}>
            Este ano
          </Link>
        </div>
        <div className="flex rounded-lg bg-slate-100 p-1">
          <Link href={href({ net: "" })} className={pill(!net)}>Todas</Link>
          {data.allNetworks.map((n) => (
            <Link key={n} href={href({ net: n })} className={pill(net === n)}>
              {networkLabel(n)}
            </Link>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-3">
          <span className="text-xs text-slate-500">
            {data.lastSync ? `Atualizado em ${formatDateTime(data.lastSync, tz)}` : "Métricas ainda não buscadas"}
          </span>
          <RefreshButton brandId={brandId} first={!data.lastSync} />
        </div>
      </div>

      {/* Alertas */}
      {(failed.length > 0 || accountIssues.length > 0) && (
        <div className="space-y-2">
          {failed.map((p) => (
            <Link
              key={p.id}
              href={`/dashboard/brands/${brandId}/posts/${p.id}`}
              className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 hover:bg-red-100"
            >
              <span aria-hidden>⚠</span>
              <span className="font-medium">Publicação falhou:</span>
              <span className="truncate">{p.caption || "(sem legenda)"}</span>
              <span className="ml-auto shrink-0 text-xs">ver e tentar de novo →</span>
            </Link>
          ))}
          {accountIssues.map((a) => (
            <Link
              key={a.id}
              href={`/dashboard/brands/${brandId}/accounts`}
              className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 hover:bg-amber-100"
            >
              <span aria-hidden>⚠</span>
              <span className="font-medium">
                Não consegui ler as métricas de {a.name} ({networkLabel(a.network)}).
              </span>
              <span className="truncate text-xs" title={a.metricsError ?? ""}>{a.metricsError}</span>
              <span className="ml-auto shrink-0 text-xs">{/expir|token|conect|permiss|OAuth/i.test(a.metricsError ?? "") ? "reconectar →" : "ver contas →"}</span>
            </Link>
          ))}
        </div>
      )}

      {/* Este ano: histórico desde 1º de janeiro */}
      {period === "ano" && (
        <div className="space-y-2">
          {historyMissing && historyRunning.length === 0 && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
              <p className="min-w-0 flex-1">
                Para ver {year} completo, o SocialHub precisa buscar na Meta os dados desde 01/01/{year} (publicações, curtidas,
                comentários e números por dia). Leva alguns minutos e roda em segundo plano.
              </p>
              <YearButton brandId={brandId} label={`Buscar dados desde 01/01/${year}`} />
            </div>
          )}
          {historyRunning.length > 0 && (
            <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
              <AutoReload />
              <p className="font-medium">Buscando os dados de {year}… a tela atualiza sozinha.</p>
              <ul className="mt-1 space-y-0.5 text-xs">
                {history.map((h) => (
                  <li key={h.account.id}>
                    {h.account.name} ({networkLabel(h.account.network)}):{" "}
                    {h.state === "done"
                      ? "pronto"
                      : h.state === "missing"
                        ? "aguardando"
                        : h.account.historyFrom
                          ? `já tem desde ${dm(h.account.historyFrom.toISOString().slice(0, 10))}`
                          : "buscando publicações…"}
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-indigo-700">Se a Meta limitar as consultas, o SocialHub continua sozinho mais tarde.</p>
            </div>
          )}
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            <p className="font-medium">O que a Meta não entrega para o ano inteiro</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {hasInstagram && (
                <li>
                  <strong>Seguidores do Instagram:</strong> a Meta só guarda o histórico dos últimos 30 dias, então o número de
                  seguidores em 01/01/{year} não existe na API. O ganho aparece a partir do primeiro dia guardado.
                </li>
              )}
              <li>
                <strong>Espectadores de lives:</strong> o Instagram não guarda os números da live depois que ela termina. No
                Facebook, a live vira um vídeo e as visualizações dele entram nas publicações, mas o pico de pessoas assistindo
                ao vivo não vem pela API. Para o relatório, anote esses números de cada live.
              </li>
            </ul>
          </div>
        </div>
      )}

      {!data.hasData && (
        <div className="rounded-xl border border-dashed bg-white p-6 text-center text-sm text-slate-600">
          Ainda não há métricas guardadas. Clique em <strong>Buscar métricas</strong> para trazer os últimos 30 dias do
          Facebook e do Instagram. Depois disso o SocialHub atualiza sozinho a cada 6 horas e vai montando o histórico.
        </div>
      )}

      {/* Cartões */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((c) => (
          <div key={c.label} className="rounded-xl border bg-white p-4">
            <p className="text-sm text-slate-500">{c.label}</p>
            <p className="mt-1 text-2xl font-semibold text-slate-900">{fmt(c.value)}</p>
            <div className="mt-1">{c.delta}</div>
            {(data.networks.length > 1 || ("startPerNet" in c && period === "ano")) && (
              <div className="mt-3 space-y-1 border-t pt-2">
                {c.perNet.map((p) => (
                  <p key={p.network} className="flex items-center justify-between text-xs text-slate-600">
                    <span className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full" style={{ background: NET_COLOR[p.network] }} />
                      {networkLabel(p.network)}
                    </span>
                    <span className="font-medium text-slate-800">
                      {"startPerNet" in c && c.startPerNet
                        ? (() => {
                            const st = c.startPerNet.find((x) => x.network === p.network);
                            return st?.value != null && st.value !== p.value ? (
                              <span title={`Em ${dm(st.date!)}: ${fmt(st.value)}`}>
                                <span className="font-normal text-slate-400">{fmt(st.value)} → </span>
                                {fmt(p.value)}
                              </span>
                            ) : (
                              fmt(p.value)
                            );
                          })()
                        : fmt(p.value)}
                    </span>
                  </p>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Totais das publicações do período */}
      <div className="flex flex-wrap gap-x-6 gap-y-1 rounded-xl border bg-white px-4 py-3 text-sm text-slate-600">
        <span>Nas publicações do período:</span>
        <span>
          <strong className="text-slate-900">{fmt(data.postTotals.likes)}</strong> curtidas/reações
        </span>
        <span>
          <strong className="text-slate-900">{fmt(data.postTotals.comments)}</strong> comentários
        </span>
        <span>
          <strong className="text-slate-900">{fmt(data.postTotals.shares)}</strong> compartilhamentos
        </span>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-6">
          {/* Gráficos */}
          <div className="grid gap-3 md:grid-cols-2">
            {charts.map((c) => (
              <div key={c.title} className="rounded-xl border bg-white p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-medium text-slate-800">{c.title}</h3>
                  <Legend networks={data.networks} />
                </div>
                <DailyChart days={data.keys} series={c.series} kind={c.kind} zeroBased={c.zeroBased ?? true} />
              </div>
            ))}
          </div>
        </div>

        {/* Lateral */}
        <aside className="space-y-4">
          <div className="rounded-xl border bg-white">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <h3 className="text-sm font-medium text-slate-800">Próximas publicações</h3>
              <Link href={`/dashboard/brands/${brandId}/calendar`} className="text-xs text-indigo-700 hover:underline">
                Calendário →
              </Link>
            </div>
            {upcoming.length === 0 ? (
              <div className="px-4 py-5 text-center text-sm text-slate-500">
                Nada agendado.
                <Link href={`/dashboard/brands/${brandId}/posts/new`} className="mt-2 block font-medium text-indigo-700 hover:underline">
                  + Novo post
                </Link>
              </div>
            ) : (
              <ul>
                {upcoming.map((p) => (
                  <li key={p.id} className="border-b last:border-0">
                    <Link href={`/dashboard/brands/${brandId}/posts/${p.id}`} className="block px-4 py-2.5 hover:bg-slate-50">
                      <p className="text-xs font-medium text-indigo-700">{formatDateTime(p.scheduledAt!, tz)}</p>
                      <p className="line-clamp-2 text-sm text-slate-800">{p.caption || "(sem legenda)"}</p>
                      <div className="mt-1 flex gap-1">
                        {p.targets.map((t) => (
                          <AccountAvatar key={t.id} account={t.account} size={6} />
                        ))}
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border bg-white p-4">
            <h3 className="mb-2 text-sm font-medium text-slate-800">Contas</h3>
            <ul className="space-y-2">
              {data.accounts.map((a) => (
                <li key={a.id} className="flex items-center gap-2 text-sm">
                  <AccountAvatar account={a} size={6} />
                  <span className="min-w-0 flex-1 truncate text-slate-800">{a.name}</span>
                  <span className="h-2 w-2 rounded-full" style={{ background: NET_COLOR[a.network] }} title={networkLabel(a.network)} />
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>

      {/* Melhores publicações */}
      <div className="rounded-xl border bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <h3 className="text-sm font-medium text-slate-800">Melhores publicações do período</h3>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500">Ordenar por</span>
            {(
              [
                ["interactions", "Interações"],
                ["views", "Visualizações"],
                ["reach", "Alcance"],
              ] as const
            ).map(([key, label]) => (
              <Link
                key={key}
                href={href({ sort: key })}
                className={`rounded px-2 py-0.5 ${sort === key ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-50"}`}
              >
                {label}
              </Link>
            ))}
            <a href={`${base}/export?days=${days}${net ? `&net=${net}` : ""}`} className="rounded border px-2 py-0.5 text-slate-700 hover:bg-slate-50">
              Exportar CSV
            </a>
          </div>
        </div>
        {data.top.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-slate-500">Nenhuma publicação neste período.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr className="border-b">
                  <th className="px-4 py-2 font-medium">Publicação</th>
                  <th className="px-2 py-2 font-medium">Data</th>
                  <th className="px-2 py-2 text-right font-medium">Visualizações</th>
                  <th className="px-2 py-2 text-right font-medium">Alcance</th>
                  <th className="px-2 py-2 text-right font-medium">Curtidas</th>
                  <th className="px-2 py-2 text-right font-medium">Coment.</th>
                  <th className="px-4 py-2 text-right font-medium">Interações</th>
                </tr>
              </thead>
              <tbody>
                {data.top.map((c) => {
                  const n = data.netOf.get(c.accountId)!;
                  return (
                    <tr key={c.id} className="border-b last:border-0 hover:bg-slate-50">
                      <td className="px-4 py-2">
                        <a href={c.permalink ?? "#"} target="_blank" rel="noreferrer" className="flex items-center gap-3">
                          {c.thumbnailUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={c.thumbnailUrl} alt="" className="h-10 w-10 shrink-0 rounded object-cover" />
                          ) : (
                            <div className="h-10 w-10 shrink-0 rounded bg-slate-100" />
                          )}
                          <span className="min-w-0">
                            <span className="flex items-center gap-1.5 text-xs text-slate-500">
                              <span className="h-2 w-2 rounded-full" style={{ background: NET_COLOR[n] }} />
                              {networkLabel(n)} · {TYPE_LABEL[c.type] ?? c.type}
                            </span>
                            <span className="line-clamp-2 block w-64 text-slate-800">{c.caption || "(sem legenda)"}</span>
                          </span>
                        </a>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-slate-600">{formatDateTime(c.publishedAt, tz)}</td>
                      <td className="px-2 py-2 text-right">{fmt(c.views)}</td>
                      <td className="px-2 py-2 text-right">{fmt(c.reach)}</td>
                      <td className="px-2 py-2 text-right">{fmt(c.likes)}</td>
                      <td className="px-2 py-2 text-right">{fmt(c.comments)}</td>
                      <td className="px-4 py-2 text-right font-medium text-slate-900">{fmt(c.interactions)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
