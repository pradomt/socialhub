import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import { NewBrandForm } from "./new-brand-form";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ lista?: string }> }) {
  const userId = await requireUserId();
  const { lista } = await searchParams;
  const brands = await db.brand.findMany({
    where: { memberships: { some: { userId } } },
    include: { _count: { select: { accounts: true, posts: true } } },
    orderBy: { createdAt: "asc" },
  });
  // Com uma marca só, a tela inicial já é o Resumo dela.
  if (brands.length === 1 && !lista) redirect(`/dashboard/brands/${brands[0].id}/overview`);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold text-slate-900">Suas marcas</h1>
      <NewBrandForm />
      {brands.length === 0 ? (
        <p className="text-slate-600">Crie sua primeira marca para conectar contas e agendar posts.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {brands.map((b) => (
            <li key={b.id}>
              <Link href={`/dashboard/brands/${b.id}`} className="block rounded-xl border bg-white p-4 hover:shadow">
                <p className="font-medium text-slate-900">{b.name}</p>
                <p className="text-sm text-slate-500">
                  {b._count.accounts} contas · {b._count.posts} posts
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
