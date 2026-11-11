"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function BrandTabs({ brandId }: { brandId: string }) {
  const path = usePathname();
  const base = `/dashboard/brands/${brandId}`;
  const tabs = [
    { href: `${base}/overview`, label: "Resumo" },
    { href: `${base}/calendar`, label: "Calendário" },
    { href: `${base}/accounts`, label: "Contas" },
  ];
  return (
    <nav className="flex gap-1 border-b">
      {tabs.map((t) => {
        const active = path.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${
              active ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
