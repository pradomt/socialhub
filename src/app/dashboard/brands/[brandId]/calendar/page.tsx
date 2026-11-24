import type { Prisma, PostStatus } from "@prisma/client";
import Link from "next/link";
import { requireBrand } from "@/lib/access";
import { db } from "@/lib/db";
import { addDays, dayKey, formatDateTime, formatTime, utcToZonedInput, weekdayMon, zonedToUtc } from "@/lib/time";
import { PostEditor } from "../post-editor";
import { STATUS } from "../ui";
import { DraggablePost, DropCell, ScrollToHour, StopLink } from "./dnd";

type View = "week" | "day" | "month" | "list";
type SP = { view?: string; date?: string; net?: string; status?: string; q?: string; compose?: string; at?: string };

const WEEKDAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const pad = (n: number) => String(n).padStart(2, "0");
const BORDER: Record<PostStatus, string> = {
  DRAFT: "border-l-slate-400",
  SCHEDULED: "border-l-indigo-500",
  PUBLISHING: "border-l-amber-500",
  PUBLISHED: "border-l-green-500",
  FAILED: "border-l-red-500",
};
const SWATCH: Record<PostStatus, string> = {
  DRAFT: "bg-slate-400",
  SCHEDULED: "bg-indigo-500",
  PUBLISHING: "bg-amber-500",
  PUBLISHED: "bg-green-500",
  FAILED: "bg-red-500",
};

export default async function CalendarPage({
  params,
  searchParams,
}: {
  params: Promise<{ brandId: string }>;
  searchParams: Promise<SP>;
}) {
  const { brandId } = await params;
  const sp = await searchParams;
  const { brand } = await requireBrand(brandId);
  const tz = brand.timezone;
  const now = new Date();
  const today = dayKey(now, tz);
  const nowLocal = utcToZonedInput(now, tz);

  const view: View = (["week", "day", "month", "list"] as const).find((v) => v === sp.view) ?? "week";
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const base = `/dashboard/brands/${brandId}/calendar`;

  // Monta links preservando filtros e visão.
  const href = (over: Partial<SP>) => {
    const merged: SP = { view, date, net: sp.net, status: sp.status, q: sp.q, ...over };
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(merged)) if (v) qs.set(k, v);
    return `${base}?${qs}`;
  };
  const closeHref = href({ compose: undefined, at: undefined });

  // Intervalo de dias da visão atual.
  let days: string[];
  if (view === "day") days = [date];
  else if (view === "week") {
    const monday = addDays(date, -weekdayMon(date));
    days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  } else {
    const first = `${date.slice(0, 8)}01`;
    const [y, m] = date.split("-").map(Number);
    const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
    days = Array.from({ length: count }, (_, i) => addDays(first, i));
  }
  const start = zonedToUtc(`${days[0]}T00:00`, tz);
  const end = zonedToUtc(`${addDays(days[days.length - 1], 1)}T00:00`, tz);
  const step = view === "day" ? 1 : view === "week" ? 7 : 0;
  const prevDate = step ? addDays(date, -step) : addDays(`${date.slice(0, 8)}01`, -1);
  const nextDate = step ? addDays(date, step) : addDays(days[days.length - 1], 1);

  // Filtros
  const where: Prisma.PostWhereInput = { brandId, scheduledAt: { gte: start, lt: end } };
  if (sp.net === "INSTAGRAM" || sp.net === "FACEBOOK" || sp.net === "YOUTUBE") where.targets = { some: { account: { network: sp.net } } };
  if (sp.status && sp.status in STATUS) where.status = sp.status as PostStatus;
  if (sp.q) {
    // MySQL (Hostinger) já ignora maiúsculas/minúsculas e não aceita "mode".
    const filter: Record<string, unknown> = { contains: sp.q };
    if (!process.env.DATABASE_URL?.startsWith("mysql")) filter.mode = "insensitive";
    where.caption = filter as Prisma.StringFilter;
  }

  const [posts, drafts] = await Promise.all([
    db.post.findMany({
      where,
      include: {
        targets: { include: { account: { select: { network: true, name: true } } } }, // inclui kind
        media: { take: 1, orderBy: { position: "asc" } },
      },
      orderBy: { scheduledAt: "asc" },
    }),
    db.post.findMany({ where: { brandId, status: "DRAFT", scheduledAt: null }, orderBy: { updatedAt: "desc" }, take: 20 }),
  ]);
  type P = (typeof posts)[number];
  const bucket = new Map<string, P[]>();
  for (const p of posts) {
    const local = utcToZonedInput(p.scheduledAt!, tz);
    const k = view === "month" ? local.slice(0, 10) : local.slice(0, 13); // dia ou dia+hora
    bucket.set(k, [...(bucket.get(k) ?? []), p]);
  }

  const fmt = (opts: Intl.DateTimeFormatOptions, key: string) => {
    const s = new Intl.DateTimeFormat("pt-BR", { ...opts, timeZone: "UTC" }).format(new Date(`${key}T12:00:00Z`));
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
  const title =
    view === "day"
      ? fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" }, date)
      : view === "week"
        ? `${fmt({ day: "numeric", month: "short" }, days[0])} – ${fmt({ day: "numeric", month: "short", year: "numeric" }, days[6])}`
        : fmt({ month: "long", year: "numeric" }, date);

  const card = (p: P, compact = false) => {
    const nets = new Set(p.targets.map((t) => t.account.network));
    const kindOf = (n: string) => {
      const k = p.targets.find((t) => t.account.network === n)?.kind;
      return k === "REEL" ? " Reel" : k === "STORY" ? " Story" : k === "SHORT" ? " Short" : k === "VIDEO" ? " Vídeo" : "";
    };
    const editable = p.status === "DRAFT" || p.status === "SCHEDULED" || p.status === "FAILED";
    const local = utcToZonedInput(p.scheduledAt!, tz);
    const thumb = p.media[0];
    return (
      <DraggablePost
        key={p.id}
        postId={p.id}
        minutes={local.slice(11, 16)}
        draggable={editable}
        href={href({ compose: p.id })}
        className={`flex items-center gap-1.5 overflow-hidden rounded border border-l-4 bg-white px-1.5 py-1 text-xs shadow-sm hover:shadow ${BORDER[p.status]}`}
      >
        {!compact && thumb?.type === "IMAGE" && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/media/${thumb.url}`} alt="" className="h-7 w-7 shrink-0 rounded object-cover" />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1">
            <b className="text-slate-900">{formatTime(p.scheduledAt!, tz)}</b>
            {nets.has("INSTAGRAM") && <span className="rounded bg-pink-100 px-0.5 text-[9px] font-bold text-pink-700">IG{kindOf("INSTAGRAM")}</span>}
            {nets.has("FACEBOOK") && <span className="rounded bg-blue-100 px-0.5 text-[9px] font-bold text-blue-700">FB{kindOf("FACEBOOK")}</span>}
            {nets.has("YOUTUBE") && <span className="rounded bg-red-100 px-0.5 text-[9px] font-bold text-red-700">YT{kindOf("YOUTUBE")}</span>}
            {p.notes && <span title="Tem notas">📝</span>}
          </span>
          <span className="block truncate text-slate-600">{p.caption || "(sem texto)"}</span>
        </span>
      </DraggablePost>
    );
  };

  return (
    <div className="space-y-4">
      {/* Barra de navegação e visões */}
      <div className="flex flex-wrap items-center gap-2">
        <Link href={href({ date: today })} className="rounded-md border bg-white px-3 py-1 text-sm hover:bg-slate-50">Hoje</Link>
        {view !== "list" && (
          <>
            <Link href={href({ date: prevDate })} className="rounded-md border bg-white px-2 py-1 text-sm hover:bg-slate-50" aria-label="Anterior">‹</Link>
            <Link href={href({ date: nextDate })} className="rounded-md border bg-white px-2 py-1 text-sm hover:bg-slate-50" aria-label="Próximo">›</Link>
          </>
        )}
        {view === "list" && (
          <>
            <Link href={href({ date: prevDate })} className="rounded-md border bg-white px-2 py-1 text-sm hover:bg-slate-50" aria-label="Mês anterior">‹</Link>
            <Link href={href({ date: nextDate })} className="rounded-md border bg-white px-2 py-1 text-sm hover:bg-slate-50" aria-label="Próximo mês">›</Link>
          </>
        )}
        <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
        <span className="text-xs text-slate-400">{formatTime(now, tz)} · {tz}</span>
        <div className="ml-auto flex overflow-hidden rounded-lg border bg-white text-sm">
          {(
            [
              ["day", "Dia"],
              ["week", "Semana"],
              ["month", "Mês"],
              ["list", "Lista"],
            ] as const
          ).map(([v, label]) => (
            <Link key={v} href={href({ view: v })} className={`px-3 py-1 ${view === v ? "bg-indigo-600 text-white" : "text-slate-700 hover:bg-slate-50"}`}>
              {label}
            </Link>
          ))}
        </div>
      </div>

      {/* Filtros */}
      <form action={base} className="flex flex-wrap items-center gap-2 text-sm">
        <input type="hidden" name="view" value={view} />
        <input type="hidden" name="date" value={date} />
        <input name="q" defaultValue={sp.q} placeholder="Buscar no texto..." className="rounded-lg border border-slate-300 bg-white px-3 py-1.5" />
        <select name="net" defaultValue={sp.net ?? ""} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5">
          <option value="">Todas as redes</option>
          <option value="INSTAGRAM">Instagram</option>
          <option value="FACEBOOK">Facebook</option>
          <option value="YOUTUBE">YouTube</option>
        </select>
        <select name="status" defaultValue={sp.status ?? ""} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5">
          <option value="">Todos os status</option>
          {Object.entries(STATUS).map(([k, v]) => (
            <option key={k} value={k}>{v.label}</option>
          ))}
        </select>
        <button className="rounded-lg border bg-white px-3 py-1.5 hover:bg-slate-50">Filtrar</button>
        {(sp.q || sp.net || sp.status) && (
          <Link href={`${base}?view=${view}&date=${date}`} className="text-indigo-700 hover:underline">Limpar</Link>
        )}
        <span className="ml-auto flex flex-wrap gap-3 text-xs text-slate-500">
          {(Object.keys(BORDER) as PostStatus[]).map((s) => (
            <span key={s} className="flex items-center gap-1">
              <span className={`inline-block h-3 w-1 rounded ${SWATCH[s]}`} />
              {STATUS[s].label}
            </span>
          ))}
        </span>
      </form>

      {/* Semana / Dia */}
      {(view === "week" || view === "day") && (
        <div className="overflow-x-auto rounded-xl border bg-white">
          <div className={view === "week" ? "min-w-[900px]" : ""}>
            <div className="grid border-b" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))` }}>
              <div />
              {days.map((d) => (
                <Link key={d} href={href({ view: "day", date: d })} className={`border-l px-2 py-1.5 text-center text-xs ${d === today ? "font-semibold text-indigo-700" : "text-slate-600"}`}>
                  {WEEKDAYS[weekdayMon(d)]} {Number(d.slice(8))}
                </Link>
              ))}
            </div>
            <div className="relative max-h-[65vh] overflow-y-auto">
              <ScrollToHour hour={7} />
              {HOURS.map((h) => (
                <div key={h} className="grid" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))` }}>
                  <div className="h-12 border-b pr-2 pt-0.5 text-right text-[11px] text-slate-400">{pad(h)}:00</div>
                  {days.map((d) => {
                    const slot = `${d}T${pad(h)}`;
                    const items = bucket.get(slot) ?? [];
                    const future = `${slot}:59` >= nowLocal;
                    const isNowCell = d === today && nowLocal.slice(11, 13) === pad(h);
                    const shown = view === "day" ? items : items.slice(0, 2);
                    return (
                      <DropCell
                        key={slot}
                        brandId={brandId}
                        date={d}
                        hour={h}
                        createHref={future ? href({ compose: "new", at: `${d}T${pad(h)}:00` }) : undefined}
                        className={`relative min-h-12 space-y-1 border-b border-l p-0.5 ${future ? "hover:bg-indigo-50/50" : "bg-slate-50/60"}`}
                      >
                        {isNowCell && (
                          <div className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-red-500" style={{ top: `${(Number(nowLocal.slice(14, 16)) / 60) * 100}%` }} />
                        )}
                        {shown.map((p) => card(p, view === "week"))}
                        {items.length > shown.length && (
                          <StopLink href={href({ view: "day", date: d })} className="block text-[11px] text-indigo-700 hover:underline">
                            +{items.length - shown.length}
                          </StopLink>
                        )}
                      </DropCell>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Mês */}
      {view === "month" && (
        <div className="overflow-x-auto">
          <div className="grid min-w-[760px] grid-cols-[repeat(7,minmax(0,1fr))] overflow-hidden rounded-xl border bg-white">
            {WEEKDAYS.map((d) => (
              <div key={d} className="border-b bg-slate-50 px-2 py-1 text-xs font-medium text-slate-500">{d}</div>
            ))}
            {Array.from({ length: weekdayMon(days[0]) }, (_, i) => (
              <div key={`pad${i}`} className="min-h-28 border-b border-r bg-slate-50/50" />
            ))}
            {days.map((d) => {
              const items = bucket.get(d) ?? [];
              return (
                <DropCell
                  key={d}
                  brandId={brandId}
                  date={d}
                  createHref={d >= today ? href({ compose: "new", at: `${d}T${d === today ? pad(Math.min(23, Number(nowLocal.slice(11, 13)) + 1)) : "10"}:00` }) : undefined}
                  className={`min-h-28 space-y-1 border-b border-r p-1.5 ${d === today ? "bg-indigo-50/40" : ""}`}
                >
                  <StopLink href={href({ view: "day", date: d })} className={`text-xs ${d === today ? "rounded-full bg-indigo-600 px-1.5 text-white" : "text-slate-500 hover:underline"}`}>
                    {Number(d.slice(8))}
                  </StopLink>
                  {items.slice(0, 3).map((p) => card(p, true))}
                  {items.length > 3 && (
                    <StopLink href={href({ view: "day", date: d })} className="block text-[11px] text-indigo-700 hover:underline">+{items.length - 3}</StopLink>
                  )}
                </DropCell>
              );
            })}
          </div>
        </div>
      )}

      {/* Lista */}
      {view === "list" && (
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-3 py-2 font-medium">Data</th>
                <th className="px-3 py-2 font-medium">Conteúdo</th>
                <th className="px-3 py-2 font-medium">Contas</th>
                <th className="px-3 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {posts.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-3 py-6 text-center text-slate-500">Nenhuma publicação neste mês.</td>
                </tr>
              )}
              {posts.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap px-3 py-2 text-slate-700">{formatDateTime(p.scheduledAt!, tz)}</td>
                  <td className="px-3 py-2">
                    <Link href={href({ compose: p.id })} scroll={false} className="flex items-center gap-2">
                      {p.media[0]?.type === "IMAGE" && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={`/media/${p.media[0].url}`} alt="" className="h-9 w-9 rounded object-cover" />
                      )}
                      {p.media[0]?.type === "VIDEO" && <span className="flex h-9 w-9 items-center justify-center rounded bg-slate-800 text-xs text-white">▶</span>}
                      <span className="line-clamp-2 text-slate-800">{p.caption || "(sem texto)"}</span>
                    </Link>
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-600">
                    {p.targets.map((t) => `${t.account.network === "INSTAGRAM" ? "@" : ""}${t.account.name}`).join(", ")}
                  </td>
                  <td className="px-3 py-2">
                    <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${STATUS[p.status].cls}`}>{STATUS[p.status].label}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {drafts.length > 0 && (
        <section className="rounded-xl border bg-white p-4">
          <h3 className="mb-2 text-sm font-medium text-slate-900">Rascunhos sem data</h3>
          <p className="mb-2 text-xs text-slate-500">Abra um rascunho e escolha uma data para ele aparecer no calendário.</p>
          <ul className="flex flex-wrap gap-2">
            {drafts.map((d) => (
              <li key={d.id}>
                <Link href={href({ compose: d.id })} scroll={false} className="block max-w-64 truncate rounded border border-l-4 border-l-slate-400 bg-white px-2 py-1 text-xs text-slate-700 hover:shadow">
                  {d.caption.slice(0, 60) || "(sem texto)"}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Janela de criar/editar sobre o calendário */}
      {sp.compose && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-2 sm:p-6">
          <div className="w-full max-w-6xl overflow-hidden rounded-xl bg-white shadow-2xl">
            <PostEditor
              key={sp.compose + (sp.at ?? "")}
              brand={brand}
              postId={sp.compose === "new" ? null : sp.compose}
              at={sp.at}
              returnTo={closeHref}
              closeHref={closeHref}
            />
          </div>
        </div>
      )}
    </div>
  );
}
