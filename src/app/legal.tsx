// Moldura simples das páginas públicas de Termos e Privacidade (exigidas pelo TikTok e pelo Google).
export function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-12">
      <article className="mx-auto max-w-2xl space-y-4 rounded-xl border bg-white p-8 text-sm leading-relaxed text-slate-700 [&_h2]:pt-2 [&_h2]:font-semibold [&_h2]:text-slate-900">
        <h1 className="text-2xl font-semibold text-slate-900">{title}</h1>
        <p className="text-xs text-slate-500">Última atualização: 11/11/2026</p>
        {children}
      </article>
    </main>
  );
}
