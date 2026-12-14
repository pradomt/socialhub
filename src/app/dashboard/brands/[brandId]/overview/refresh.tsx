"use client";

import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";
import { refreshMetrics, requestYearHistory } from "../actions";

export function RefreshButton({ brandId, first }: { brandId: string; first: boolean }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => start(() => refreshMetrics(brandId))}
      className="rounded-lg border bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
    >
      {pending ? (first ? "Buscando 30 dias de dados…" : "Atualizando…") : first ? "Buscar métricas" : "Atualizar"}
    </button>
  );
}

export function YearButton({ brandId, label }: { brandId: string; label: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => start(() => requestYearHistory(brandId))}
      className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
    >
      {pending ? "Começando…" : label}
    </button>
  );
}

// Enquanto o histórico é buscado, recarrega a tela a cada 20 segundos.
export function AutoReload({ seconds = 20 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}
