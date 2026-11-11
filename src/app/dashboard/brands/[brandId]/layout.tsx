import Link from "next/link";
import { requireBrand } from "@/lib/access";
import { BrandTabs } from "./tabs";

export default async function BrandLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ brandId: string }>;
}) {
  const { brandId } = await params;
  const { brand } = await requireBrand(brandId);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/dashboard?lista=1" className="text-sm text-slate-500 hover:underline">← Marcas</Link>
          <h1 className="text-2xl font-semibold text-slate-900">{brand.name}</h1>
        </div>
        <Link
          href={`/dashboard/brands/${brand.id}/posts/new`}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          + Novo post
        </Link>
      </div>
      <BrandTabs brandId={brand.id} />
      {children}
    </div>
  );
}
