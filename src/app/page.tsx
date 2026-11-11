import Link from "next/link";
import { redirect } from "next/navigation";
import { getUserId } from "@/lib/session";

export default async function Home() {
  if (await getUserId()) redirect("/dashboard");
  return (
    <main className="min-h-screen flex flex-col items-center justify-center gap-6 px-4 bg-slate-50 text-center">
      <h1 className="text-4xl font-bold text-slate-900">SocialHub</h1>
      <p className="max-w-md text-slate-600">
        Planeje, agende e analise suas publicações no Instagram, Facebook e YouTube em um só lugar.
      </p>
      <div className="flex gap-3">
        <Link href="/signup" className="rounded-lg bg-indigo-600 px-5 py-2 font-medium text-white hover:bg-indigo-700">
          Criar conta
        </Link>
        <Link href="/login" className="rounded-lg border border-slate-300 px-5 py-2 font-medium text-slate-800 hover:bg-white">
          Entrar
        </Link>
      </div>
      <footer className="flex gap-4 text-xs text-slate-500">
        <Link href="/termos" className="hover:underline">Termos de Uso</Link>
        <Link href="/privacidade" className="hover:underline">Política de Privacidade</Link>
      </footer>
    </main>
  );
}
