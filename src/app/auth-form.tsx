"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { FormState } from "./actions";

type Props = {
  mode: "login" | "signup";
  action: (state: FormState, form: FormData) => Promise<FormState>;
};

export function AuthForm({ mode, action }: Props) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const isSignup = mode === "signup";
  return (
    <main className="min-h-screen flex items-center justify-center px-4 bg-slate-50">
      <form action={formAction} className="w-full max-w-sm bg-white rounded-xl shadow p-6 space-y-4">
        <h1 className="text-2xl font-semibold text-slate-900">{isSignup ? "Criar conta" : "Entrar"}</h1>
        {isSignup && <Field name="name" label="Nome" />}
        <Field name="email" label="E-mail" type="email" />
        <Field name="password" label="Senha" type="password" />
        {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
        <button
          disabled={pending}
          className="w-full rounded-lg bg-indigo-600 py-2 font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          {pending ? "Aguarde..." : isSignup ? "Criar conta" : "Entrar"}
        </button>
        <p className="text-sm text-slate-600 text-center">
          {isSignup ? (
            <>Já tem conta? <Link className="text-indigo-600" href="/login">Entrar</Link></>
          ) : (
            <>Não tem conta? <Link className="text-indigo-600" href="/signup">Criar conta</Link></>
          )}
        </p>
      </form>
    </main>
  );
}

function Field({ name, label, type = "text" }: { name: string; label: string; type?: string }) {
  return (
    <label className="block">
      <span className="text-sm text-slate-700">{label}</span>
      <input
        name={name}
        type={type}
        required
        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
      />
    </label>
  );
}
