"use client";

import { useTransition } from "react";
import { refreshMetrics } from "../actions";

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
