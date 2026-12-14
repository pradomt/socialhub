import { db } from "@/lib/db";
import { requireBrand } from "@/lib/access";
import { saveAccountSelection } from "../../actions";
import { AccountAvatar } from "../../ui";

// Depois do login da Meta, todas as Páginas (ou Instagrams) do perfil chegam aqui.
// Ele marca as que pertencem a esta marca; as desmarcadas são removidas dela.
export default async function SelectAccountsPage({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  const { brand } = await requireBrand(brandId);
  const accounts = await db.socialAccount.findMany({ where: { brandId }, orderBy: { name: "asc" } });
  const pages = accounts.filter((a) => a.network === "FACEBOOK");
  const igByPage = new Map(accounts.filter((a) => a.network === "INSTAGRAM").map((a) => [a.parentExternalId, a]));
  const channels = accounts.filter((a) => a.network === "YOUTUBE");
  // Instagram sem Página nesta marca (login do Instagram, ou Página não trazida): aparece sozinho.
  const pageIds = new Set(pages.map((p) => p.externalId));
  const loneIg = accounts.filter((a) => a.network === "INSTAGRAM" && !(a.parentExternalId && pageIds.has(a.parentExternalId)));
  const save = saveAccountSelection.bind(null, brand.id);

  return (
    <form action={save} className="rounded-xl border bg-white p-4 space-y-4">
      <div>
        <h2 className="font-medium text-slate-900">Quais contas são da marca {brand.name}?</h2>
        <p className="text-sm text-slate-600">As contas que você desmarcar saem desta marca. Dá para mudar depois.</p>
      </div>
      <ul className="divide-y">
        {pages.map((p) => {
          const ig = igByPage.get(p.externalId);
          return (
            <li key={p.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3">
              <Option id={p.id} label={p.name} sub="Página do Facebook" account={p} />
              {ig && <Option id={ig.id} label={`@${ig.name}`} sub="Instagram" account={ig} />}
            </li>
          );
        })}
        {loneIg.map((ig) => (
          <li key={ig.id} className="py-3">
            <Option id={ig.id} label={`@${ig.name}`} sub="Instagram" account={ig} />
          </li>
        ))}
        {channels.map((c) => (
          <li key={c.id} className="py-3">
            <Option id={c.id} label={c.name} sub="Canal do YouTube" account={c} />
          </li>
        ))}
      </ul>
      <button className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
        Salvar
      </button>
    </form>
  );
}

function Option({
  id,
  label,
  sub,
  account,
}: {
  id: string;
  label: string;
  sub: string;
  account: { avatarUrl: string | null; name: string };
}) {
  return (
    <label className="flex min-w-56 cursor-pointer items-center gap-3">
      <input type="checkbox" name="keep" value={id} defaultChecked className="h-4 w-4 accent-indigo-600" />
      <AccountAvatar account={account} />
      <span>
        <span className="block text-sm text-slate-900">{label}</span>
        <span className="block text-xs text-slate-500">{sub}</span>
      </span>
    </label>
  );
}
