import Link from "next/link";
import { db } from "@/lib/db";
import { requireBrand } from "@/lib/access";
import { AccountAvatar, networkLabel } from "../ui";

const MESSAGES: Record<string, { text: string; ok: boolean }> = {
  ok: { text: "Contas atualizadas.", ok: true },
  cancelado: { text: "Conexão cancelada.", ok: false },
  "sem-paginas": { text: "Nenhuma Página do Facebook foi encontrada nesse perfil.", ok: false },
  "sem-instagram": {
    text: "Nenhuma Página desse perfil do Facebook tem Instagram profissional vinculado. Use o botão Conectar Instagram, que entra direto pelo login do Instagram.",
    ok: false,
  },
  "ig-ok": { text: "Instagram conectado.", ok: true },
  "ig-config": { text: "Falta INSTAGRAM_CONFIG_ID (ID da configuração do login unificado) no arquivo .env.", ok: false },
  erro: { text: "Não foi possível conectar. Tente de novo.", ok: false },
  "yt-ok": { text: "Canal do YouTube conectado.", ok: true },
  "yt-sem-canal": { text: "Essa conta Google não tem canal do YouTube. Crie o canal no YouTube e tente de novo.", ok: false },
  "yt-config": { text: "Faltam GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET no arquivo .env.", ok: false },
};

export default async function AccountsPage({
  params,
  searchParams,
}: {
  params: Promise<{ brandId: string }>;
  searchParams: Promise<{ meta?: string; detalhe?: string }>;
}) {
  const { brandId } = await params;
  const { meta, detalhe } = await searchParams;
  const { brand } = await requireBrand(brandId);
  const accounts = await db.socialAccount.findMany({
    where: { brandId },
    orderBy: [{ network: "asc" }, { name: "asc" }],
  });
  const notice = meta ? MESSAGES[meta] : undefined;

  return (
    <div className="space-y-4">
      {notice && (
        <p className={`rounded-lg px-4 py-2 text-sm ${notice.ok ? "bg-green-50 text-green-800" : "bg-amber-50 text-amber-800"}`}>
          {notice.text}
          {detalhe && <span className="mt-1 block text-xs opacity-80">Detalhe: {detalhe}</span>}
        </p>
      )}
      <section className="rounded-xl border bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-medium text-slate-900">Contas desta marca</h2>
          <div className="flex flex-wrap gap-2">
            {accounts.length > 0 && (
              <Link
                href={`/dashboard/brands/${brand.id}/accounts/select`}
                className="rounded-lg border px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Escolher contas
              </Link>
            )}
            <a
              href={`/api/youtube/connect?brandId=${brand.id}`}
              className="rounded-lg border px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {accounts.some((a) => a.network === "YOUTUBE") ? "Reconectar YouTube" : "Conectar YouTube"}
            </a>
            <a
              href={`/api/meta/connect?brandId=${brand.id}&mode=facebook`}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
              {accounts.some((a) => a.network === "FACEBOOK") ? "Conectar outro Facebook" : "Conectar Facebook"}
            </a>
            <a
              href={`/api/instagram/connect?brandId=${brand.id}`}
              className="rounded-lg bg-pink-600 px-4 py-2 text-sm font-medium text-white hover:bg-pink-700"
            >
              {accounts.some((a) => a.network === "INSTAGRAM") ? "Conectar outro Instagram" : "Conectar Instagram"}
            </a>
          </div>
        </div>
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 space-y-1">
          <p>
            <strong>Facebook:</strong> entra com o perfil do Facebook que administra a Página. Para usar outro perfil, saia do
            Facebook neste navegador antes (ou use uma janela anônima).
          </p>
          <p>
            <strong>Instagram:</strong> entra com o Instagram (conta profissional) e você escolhe a conta, mesmo que ela seja de
            outro dono ou não tenha Página vinculada.{" "}
            <a href={`/api/meta/connect?brandId=${brand.id}&mode=instagram`} className="text-indigo-700 underline">
              Ou trazer o Instagram vinculado a uma Página do Facebook
            </a>
            .
          </p>
        </div>
        {accounts.length === 0 ? (
          <p className="text-sm text-slate-600">Nenhuma conta conectada ainda nesta marca.</p>
        ) : (
          <ul className="divide-y">
            {accounts.map((a) => (
              <li key={a.id} className="flex items-center gap-3 py-2">
                <AccountAvatar account={a} />
                <span className="text-sm text-slate-900">{a.name}</span>
                <span className="ml-auto text-xs text-slate-500">
                  {networkLabel(a.network)}
                  {a.network === "INSTAGRAM" && (a.parentExternalId ? " · pela Página" : " · sem Página")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
