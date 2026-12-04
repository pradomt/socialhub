import "server-only";
import { decrypt } from "@/lib/crypto";
import { db } from "@/lib/db";
import {
  postComment,
  publishFacebookStory,
  publishFacebookVideo,
  publishInstagramStory,
  publishInstagramReel,
  publishToFacebook,
  publishToInstagram,
} from "@/lib/meta/publish";
import { uploadVideo } from "@/lib/google/youtube";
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
  const files = await Promise.all(post.media.map(async (m) => ({ kind: m.type, ...(await readUpload(m.url)) })));
  const video = files.find((f) => f.kind === "VIDEO");
  const images = files.filter((f) => f.kind === "IMAGE");

  let failed = 0;
  for (const target of post.targets) {
    if (target.status === "PUBLISHED") continue;
    const acc = target.account;
    const caption = target.caption ?? post.caption;
    try {
      const token = decrypt(acc.accessToken);
      let externalId: string;
      const single = video ?? images[0];
      let warning: string | null = null;
      if (acc.network === "YOUTUBE") {
        if (!video) throw new Error("YouTube precisa de 1 vídeo");
        // No YouTube o token salvo é o "refresh token" do Google.
        const up = await uploadVideo(
          token,
          { title: target.title || caption.slice(0, 100) || "Vídeo", description: caption, privacy: target.privacy || "public", short: target.kind === "SHORT" },
          video,
        );
        externalId = up.id;
        if (up.privacy !== (target.privacy || "public")) {
          warning = "Enviado, mas o YouTube deixou o vídeo como privado (projeto do Google ainda sem auditoria). Mude para público no YouTube Studio.";
        }
        if (post.firstComment) warning = [warning, "O primeiro comentário não é enviado no YouTube."].filter(Boolean).join(" ");
      } else if (target.kind === "STORY") {
        if (!single) throw new Error("Story precisa de uma imagem ou um vídeo");
        externalId =
          acc.network === "FACEBOOK"
            ? await publishFacebookStory(acc.externalId, token, single, !!video)
            : await publishInstagramStory(acc.externalId, acc.parentExternalId ?? "", token, single, !!video);
      } else if (acc.network === "FACEBOOK") {
        externalId = video
          ? await publishFacebookVideo(acc.externalId, token, caption, video, target.kind === "REEL")
          : await publishToFacebook(acc.externalId, token, caption, images);
      } else {
        externalId = video
          ? await publishInstagramReel(acc.externalId, token, caption, video)
          : await publishToInstagram(acc.externalId, acc.parentExternalId ?? "", token, caption, images);
      }
      // Stories não aceitam comentários.
      if (post.firstComment && target.kind !== "STORY" && acc.network !== "YOUTUBE") {
        try {
          await postComment(externalId, token, post.firstComment);
        } catch (err) {
          warning = `Publicado, mas o primeiro comentário falhou: ${err instanceof Error ? err.message : err}`;
        }
      }
      await db.postTarget.update({
        where: { id: target.id },
        data: { status: "PUBLISHED", externalId, error: warning, publishedAt: new Date() },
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
