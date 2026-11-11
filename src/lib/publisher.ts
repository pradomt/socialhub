import "server-only";
import { decrypt } from "@/lib/crypto";
import { db } from "@/lib/db";
import { publishToFacebook, publishToInstagram } from "@/lib/meta/publish";
import { readUpload } from "@/lib/storage";

// Publica um post em todas as contas de destino que ainda não foram publicadas.
export async function publishPost(postId: string) {
  // "Reserva" o post para evitar publicação dupla se duas rodadas coincidirem.
  const claimed = await db.post.updateMany({
    where: { id: postId, status: "SCHEDULED" },
    data: { status: "PUBLISHING" },
  });
  if (claimed.count === 0) return;

  const post = await db.post.findUniqueOrThrow({
    where: { id: postId },
    include: { media: { orderBy: { position: "asc" } }, targets: { include: { account: true } } },
  });
  const images = await Promise.all(post.media.map((m) => readUpload(m.url)));

  let failed = 0;
  for (const target of post.targets) {
    if (target.status === "PUBLISHED") continue;
    const acc = target.account;
    try {
      const token = decrypt(acc.accessToken);
      const externalId =
        acc.network === "FACEBOOK"
          ? await publishToFacebook(acc.externalId, token, post.caption, images)
          : await publishToInstagram(acc.externalId, acc.parentExternalId ?? "", token, post.caption, images);
      await db.postTarget.update({
        where: { id: target.id },
        data: { status: "PUBLISHED", externalId, error: null, publishedAt: new Date() },
      });
    } catch (err) {
      failed++;
      await db.postTarget.update({
        where: { id: target.id },
        data: { status: "FAILED", error: err instanceof Error ? err.message : String(err) },
      });
    }
  }
  await db.post.update({ where: { id: postId }, data: { status: failed ? "FAILED" : "PUBLISHED" } });
}

export async function publishDuePosts() {
  const due = await db.post.findMany({
    where: { status: "SCHEDULED", scheduledAt: { lte: new Date() } },
    select: { id: true },
    orderBy: { scheduledAt: "asc" },
    take: 20,
  });
  for (const p of due) {
    try {
      await publishPost(p.id);
    } catch (err) {
      console.error("[publicação] erro no post", p.id, err);
    }
  }
}
