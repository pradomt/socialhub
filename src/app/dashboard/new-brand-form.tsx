"use client";

import { useActionState } from "react";
import { createBrand } from "../actions";

export function NewBrandForm() {
  const [state, action, pending] = useActionState(createBrand, undefined);
  return (
    <form action={action} className="flex flex-col gap-2 sm:flex-row">
      <input
        name="name"
        placeholder="Nome da marca"
        required
        className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
      />
      <button disabled={pending} className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white disabled:opacity-60">
        Adicionar marca
      </button>
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
    </form>
  );
}
