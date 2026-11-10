import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireUserId } from "@/lib/session";

export default async function BrandPage({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  const userId = await requireUserId();
  const brand = await db.brand.findFirst({
    where: { id: brandId, memberships: { some: { userId } } },
    include: { accounts: true },
  });
  if (!brand) notFound();

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold text-slate-900">{brand.name}</h1>
      <section className="rounded-xl border bg-white p-4 space-y-3">
        <h2 className="font-medium text-slate-900">Contas conectadas</h2>
        {brand.accounts.length === 0 ? (
          <p className="text-sm text-slate-600">
            Nenhuma conta ainda. A conexão com Instagram e Facebook chega na próxima etapa.
          </p>
        ) : (
          <ul className="text-sm text-slate-700">
            {brand.accounts.map((a) => (
              <li key={a.id}>{a.network === "INSTAGRAM" ? "Instagram" : "Facebook"} · {a.name}</li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
