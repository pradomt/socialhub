import Link from "next/link";
import { db } from "@/lib/db";
import { requireBrand } from "@/lib/access";
import { dayKey, formatTime, zonedToUtc } from "@/lib/time";
import { STATUS } from "../ui";

const WEEKDAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const pad = (n: number) => String(n).padStart(2, "0");

export default async function CalendarPage({
  params,
  searchParams,
}: {
  params: Promise<{ brandId: string }>;
  searchParams: Promise<{ month?: string }>;
}) {
  const { brandId } = await params;
  const { month } = await searchParams;
  const { brand } = await requireBrand(brandId);
  const tz = brand.timezone;

  const today = dayKey(new Date(), tz);
  const [y, m] = (month && /^\d{4}-\d{2}$/.test(month) ? month : today.slice(0, 7)).split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const firstWeekday = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7; // segunda = 0
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`;
  const next = m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
  const rawTitle = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  );
  const title = rawTitle.charAt(0).toUpperCase() + rawTitle.slice(1);

  const start = zonedToUtc(`${y}-${pad(m)}-01T00:00`, tz);
  const end = zonedToUtc(`${next}-01T00:00`, tz);
  const [posts, drafts] = await Promise.all([
    db.post.findMany({
      where: { brandId, scheduledAt: { gte: start, lt: end } },
      include: { targets: { include: { account: { select: { network: true } } } }, media: { take: 1, orderBy: { position: "asc" } } },
      orderBy: { scheduledAt: "asc" },
    }),
    db.post.findMany({ where: { brandId, status: "DRAFT", scheduledAt: null }, orderBy: { updatedAt: "desc" } }),
  ]);
  const byDay = new Map<string, typeof posts>();
  for (const p of posts) {
    const k = dayKey(p.scheduledAt!, tz);
    byDay.set(k, [...(byDay.get(k) ?? []), p]);
  }

  const cells: (number | null)[] = [
    ...Array(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7) cells.push(null);
  const base = `/dashboard/brands/${brandId}`;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Link href={`?month=${prev}`} className="rounded-md border px-2 py-1 text-sm hover:bg-white" aria-label="Mês anterior">‹</Link>
        <h2 className="min-w-44 text-center text-lg font-semibold text-slate-900">{title}</h2>
        <Link href={`?month=${next}`} className="rounded-md border px-2 py-1 text-sm hover:bg-white" aria-label="Próximo mês">›</Link>
        <Link href="?" className="ml-2 text-sm text-indigo-700 hover:underline">Hoje</Link>
      </div>

      <div className="overflow-x-auto">
        <div className="grid min-w-[700px] grid-cols-7 overflow-hidden rounded-xl border bg-white">
          {WEEKDAYS.map((d) => (
            <div key={d} className="border-b bg-slate-50 px-2 py-1 text-xs font-medium text-slate-500">{d}</div>
          ))}
          {cells.map((day, i) => {
            if (!day) return <div key={i} className="min-h-28 border-b border-r bg-slate-50/50" />;
            const key = `${y}-${pad(m)}-${pad(day)}`;
            const items = byDay.get(key) ?? [];
            return (
              <div key={i} className={`group min-h-28 border-b border-r p-1.5 ${key === today ? "bg-indigo-50/40" : ""}`}>
                <div className="flex items-center justify-between">
                  <span className={`text-xs ${key === today ? "rounded-full bg-indigo-600 px-1.5 text-white" : "text-slate-500"}`}>{day}</span>
                  {key >= today && (
                    <Link href={`${base}/posts/new?date=${key}`} className="invisible text-xs text-indigo-700 group-hover:visible" aria-label="Novo post neste dia">+</Link>
                  )}
                </div>
                <ul className="mt-1 space-y-1">
                  {items.map((p) => {
                    const nets = new Set(p.targets.map((t) => t.account.network));
                    return (
                      <li key={p.id}>
                        <Link href={`${base}/posts/${p.id}`} className={`block truncate rounded px-1.5 py-1 text-xs ${STATUS[p.status].cls}`}>
                          <b>{formatTime(p.scheduledAt!, tz)}</b>{" "}
                          {nets.has("INSTAGRAM") && "IG "}
                          {nets.has("FACEBOOK") && "FB "}
                          {p.caption.slice(0, 40) || "(sem texto)"}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </div>

      {drafts.length > 0 && (
        <section className="rounded-xl border bg-white p-4">
          <h3 className="mb-2 text-sm font-medium text-slate-900">Rascunhos sem data</h3>
          <ul className="space-y-1">
            {drafts.map((d) => (
              <li key={d.id}>
                <Link href={`${base}/posts/${d.id}`} className="text-sm text-indigo-700 hover:underline">
                  {d.caption.slice(0, 80) || "(sem texto)"}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
