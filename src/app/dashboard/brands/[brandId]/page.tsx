import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireUserId } from "@/lib/session";

const MESSAGES: Record<string, { text: string; ok: boolean }> = {
  ok: { text: "Contas conectadas com sucesso.", ok: true },
  cancelado: { text: "Conexão cancelada.", ok: false },
  "sem-paginas": { text: "Nenhuma Página do Facebook foi encontrada nessa conta.", ok: false },
  erro: { text: "Não foi possível conectar. Tente de novo.", ok: false },
};

export default async function BrandPage({
  params,
  searchParams,
}: {
  params: Promise<{ brandId: string }>;
  searchParams: Promise<{ meta?: string }>;
}) {
  const { brandId } = await params;
  const { meta } = await searchParams;
  const userId = await requireUserId();
  const brand = await db.brand.findFirst({
    where: { id: brandId, memberships: { some: { userId } } },
    include: { accounts: { orderBy: [{ network: "asc" }, { name: "asc" }] } },
  });
  if (!brand) notFound();
  const notice = meta ? MESSAGES[meta] : undefined;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold text-slate-900">{brand.name}</h1>
      {notice && (
        <p className={`rounded-lg px-4 py-2 text-sm ${notice.ok ? "bg-green-50 text-green-800" : "bg-amber-50 text-amber-800"}`}>
          {notice.text}
        </p>
      )}
      <section className="rounded-xl border bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-medium text-slate-900">Contas conectadas</h2>
          <a
            href={`/api/meta/connect?brandId=${brand.id}`}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            {brand.accounts.length ? "Atualizar conexão" : "Conectar Instagram e Facebook"}
          </a>
        </div>
        {brand.accounts.length === 0 ? (
          <p className="text-sm text-slate-600">
            Conecte suas Páginas do Facebook. Os perfis profissionais do Instagram vinculados a elas entram juntos.
          </p>
        ) : (
          <ul className="divide-y">
            {brand.accounts.map((a) => (
              <li key={a.id} className="flex items-center gap-3 py-2">
                {a.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={a.avatarUrl} alt="" className="h-8 w-8 rounded-full" />
                ) : (
                  <div className="h-8 w-8 rounded-full bg-slate-200" />
                )}
                <span className="text-sm text-slate-900">{a.name}</span>
                <span className="ml-auto text-xs text-slate-500">
                  {a.network === "INSTAGRAM" ? "Instagram" : "Facebook"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
