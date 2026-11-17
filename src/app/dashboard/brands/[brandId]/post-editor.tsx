import type { Brand } from "@prisma/client";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { formatDateTime, utcToZonedInput } from "@/lib/time";
import { deletePost, retryPost, savePost } from "./actions";
import { Composer, type ComposerInitial } from "./composer";
import { AccountAvatar, KIND_LABEL, StatusBadge, networkLabel } from "./ui";

// Editor (novo ou existente) ou, se já publicado, os detalhes do post.
// Usado tanto na página do post quanto na janela sobre o calendário.
export async function PostEditor({
  brand,
  postId,
  at,
  returnTo,
  closeHref,
}: {
  brand: Brand;
  postId: string | null;
  at?: string;
  returnTo: string;
  closeHref?: string;
}) {
  const accounts = await db.socialAccount.findMany({
    where: { brandId: brand.id },
    select: { id: true, name: true, network: true, avatarUrl: true },
    orderBy: [{ network: "desc" }, { name: "asc" }],
  });

  if (!postId) {
    const initial: ComposerInitial = {
      caption: "",
      captions: {},
      accountIds: [],
      scheduledAt: at && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(at) ? at : "",
      media: [],
      firstComment: "",
      comments: {},
      covers: {},
      notes: "",
      kinds: {},
      ytTitle: "",
      ytPrivacy: "public",
    };
    return (
      <Composer
        title="Criar publicação"
        action={savePost.bind(null, brand.id, null)}
        accounts={accounts}
        initial={initial}
        returnTo={returnTo}
        closeHref={closeHref}
      />
    );
  }

  const post = await db.post.findFirst({
    where: { id: postId, brandId: brand.id },
    include: { media: { orderBy: { position: "asc" } }, targets: { include: { account: true } } },
  });
  if (!post) notFound();
  const editable = post.status === "DRAFT" || post.status === "SCHEDULED" || post.status === "FAILED";

  const statusList = post.targets.length > 0 && post.status !== "DRAFT" && (
    <ul className="divide-y border-b bg-white">
      {post.targets.map((t) => (
        <li key={t.id} className="flex flex-wrap items-center gap-3 px-5 py-2">
          <AccountAvatar account={t.account} size={6} />
          <span className="text-sm text-slate-900">{t.account.name}</span>
          <span className="text-xs text-slate-500">
            {networkLabel(t.account.network)}
            {t.kind === "POST" ? "" : ` · ${KIND_LABEL[t.kind]}`}
          </span>
          <span className="ml-auto">
            <StatusBadge status={t.status} />
          </span>
          {t.firstComment && <p className="w-full text-xs text-slate-500">Comentário: {t.firstComment}</p>}
          {t.error && <p className="w-full text-xs text-red-700">{t.error}</p>}
        </li>
      ))}
    </ul>
  );
  const actions = (
    <div className="flex flex-wrap items-center gap-2 border-b bg-slate-50 px-5 py-2">
      <StatusBadge status={post.status} />
      {post.scheduledAt && <span className="text-sm text-slate-600">{formatDateTime(post.scheduledAt, brand.timezone)}</span>}
      <div className="ml-auto flex gap-2">
        {post.status === "FAILED" && (
          <form action={retryPost.bind(null, brand.id, post.id)}>
            <button className="rounded-lg bg-indigo-600 px-3 py-1 text-sm font-medium text-white">Tentar de novo</button>
          </form>
        )}
        {post.status !== "PUBLISHING" && (
          <form action={deletePost.bind(null, brand.id, post.id)}>
            <input type="hidden" name="returnTo" value={returnTo} />
            <button className="rounded-lg border border-red-300 px-3 py-1 text-sm text-red-700 hover:bg-red-50">Excluir</button>
          </form>
        )}
      </div>
    </div>
  );

  if (!editable) {
    return (
      <div className="flex max-h-[90vh] flex-col">
        <header className="flex items-center border-b px-5 py-3">
          <h2 className="text-lg font-semibold text-slate-900">Publicação</h2>
          {closeHref && (
            <a href={closeHref} className="ml-auto rounded-md px-2 text-2xl leading-none text-slate-500 hover:bg-slate-100" aria-label="Fechar">
              ×
            </a>
          )}
        </header>
        <div className="overflow-y-auto">
          {actions}
          {statusList}
          <div className="space-y-3 p-5">
            <p className="whitespace-pre-wrap text-sm text-slate-800">{post.caption}</p>
            <div className="flex flex-wrap gap-2">
              {post.media.map((m) =>
                m.type === "VIDEO" ? (
                  <video key={m.id} src={`/media/${m.url}`} controls className="h-40 rounded-lg bg-black" />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={m.id} src={`/media/${m.url}`} alt="" className="h-24 w-24 rounded-lg object-cover" />
                ),
              )}
            </div>
            {post.firstComment && <p className="text-sm text-slate-600">Primeiro comentário: {post.firstComment}</p>}
            {post.notes && <p className="rounded bg-amber-50 px-3 py-2 text-sm text-slate-700">Notas: {post.notes}</p>}
          </div>
        </div>
      </div>
    );
  }

  const captions: ComposerInitial["captions"] = {};
  for (const t of post.targets) if (t.caption) captions[t.account.network] = t.caption;
  const comments: ComposerInitial["comments"] = {};
  for (const t of post.targets) if (t.firstComment) comments[t.account.network] = t.firstComment;
  const covers: ComposerInitial["covers"] = {};
  for (const t of post.targets) if (t.coverUrl) covers[t.account.network] = `/media/${t.coverUrl}`;
  const kinds: ComposerInitial["kinds"] = {};
  for (const t of post.targets) kinds[t.account.network] = t.kind;
  const yt = post.targets.find((t) => t.account.network === "YOUTUBE");
  return (
    <div className="flex max-h-[90vh] flex-col">
      {post.status !== "DRAFT" && (
        <div className="shrink-0">
          {actions}
          {post.status === "FAILED" && statusList}
        </div>
      )}
      {post.status === "DRAFT" && <div className="shrink-0">{actions}</div>}
      <div className="min-h-0 flex-1">
        <Composer
          title="Editar publicação"
          action={savePost.bind(null, brand.id, post.id)}
          accounts={accounts}
          returnTo={returnTo}
          closeHref={closeHref}
          initial={{
            caption: post.caption,
            captions,
            accountIds: post.targets.map((t) => t.accountId),
            scheduledAt: post.scheduledAt ? utcToZonedInput(post.scheduledAt, brand.timezone) : "",
            media: post.media.map((m) => ({ id: m.id, src: `/media/${m.url}`, kind: m.type })),
            firstComment: post.firstComment ?? "",
            comments,
            covers,
            notes: post.notes ?? "",
            kinds,
            ytTitle: yt?.title ?? "",
            ytPrivacy: yt?.privacy ?? "public",
          }}
        />
      </div>
    </div>
  );
}
