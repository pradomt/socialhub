import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireBrand } from "@/lib/access";
import { formatDateTime, utcToZonedInput } from "@/lib/time";
import { deletePost, retryPost, savePost } from "../../actions";
import { Composer } from "../../composer";
import { AccountAvatar, StatusBadge, networkLabel } from "../../ui";

export default async function PostPage({ params }: { params: Promise<{ brandId: string; postId: string }> }) {
  const { brandId, postId } = await params;
  const { brand } = await requireBrand(brandId);
  const post = await db.post.findFirst({
    where: { id: postId, brandId },
    include: { media: { orderBy: { position: "asc" } }, targets: { include: { account: true } } },
  });
  if (!post) notFound();
  const accounts = await db.socialAccount.findMany({
    where: { brandId },
    select: { id: true, name: true, network: true, avatarUrl: true },
    orderBy: [{ network: "desc" }, { name: "asc" }],
  });
  const editable = post.status === "DRAFT" || post.status === "SCHEDULED" || post.status === "FAILED";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold text-slate-900">Post</h2>
        <StatusBadge status={post.status} />
        {post.scheduledAt && (
          <span className="text-sm text-slate-600">{formatDateTime(post.scheduledAt, brand.timezone)}</span>
        )}
        <div className="ml-auto flex gap-2">
          {post.status === "FAILED" && (
            <form action={retryPost.bind(null, brandId, post.id)}>
              <button className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white">Tentar de novo</button>
            </form>
          )}
          {post.status !== "PUBLISHING" && (
            <form action={deletePost.bind(null, brandId, post.id)}>
              <button className="rounded-lg border border-red-300 px-3 py-1.5 text-sm text-red-700 hover:bg-red-50">Excluir</button>
            </form>
          )}
        </div>
      </div>

      {post.targets.length > 0 && post.status !== "DRAFT" && (
        <ul className="divide-y rounded-xl border bg-white">
          {post.targets.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-3 px-4 py-2">
              <AccountAvatar account={t.account} size={6} />
              <span className="text-sm text-slate-900">{t.account.name}</span>
              <span className="text-xs text-slate-500">{networkLabel(t.account.network)}</span>
              <span className="ml-auto"><StatusBadge status={t.status} /></span>
              {t.error && <p className="w-full text-xs text-red-700">{t.error}</p>}
            </li>
          ))}
        </ul>
      )}

      {editable ? (
        <Composer
          action={savePost.bind(null, brandId, post.id)}
          accounts={accounts}
          initial={{
            caption: post.caption,
            accountIds: post.targets.map((t) => t.accountId),
            scheduledAt: post.scheduledAt ? utcToZonedInput(post.scheduledAt, brand.timezone) : "",
            media: post.media.map((m) => ({ id: m.id, src: `/media/${m.url}` })),
          }}
        />
      ) : (
        <div className="rounded-xl border bg-white p-4 space-y-3">
          <p className="whitespace-pre-wrap text-sm text-slate-800">{post.caption}</p>
          <div className="flex flex-wrap gap-2">
            {post.media.map((m) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={m.id} src={`/media/${m.url}`} alt="" className="h-24 w-24 rounded-lg object-cover" />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
