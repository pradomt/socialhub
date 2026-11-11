"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireBrand } from "@/lib/access";
import { db } from "@/lib/db";
import { publishPost } from "@/lib/publisher";
import { ALLOWED_IMAGE_TYPES, MAX_IMAGE_BYTES, saveUpload } from "@/lib/storage";
import { zonedToUtc } from "@/lib/time";

export type PostFormState = { error?: string } | undefined;

const MAX_IMAGES = 10;
const IG_CAPTION_LIMIT = 2200;

export async function saveAccountSelection(brandId: string, form: FormData) {
  await requireBrand(brandId);
  const keep = form.getAll("keep").map(String);
  await db.socialAccount.deleteMany({ where: { brandId, id: { notIn: keep } } });
  revalidatePath(`/dashboard/brands/${brandId}`, "layout");
  redirect(`/dashboard/brands/${brandId}/accounts?meta=ok`);
}

// Cria ou edita um post. intent: "draft" | "schedule" | "now"
export async function savePost(
  brandId: string,
  postId: string | null,
  _: PostFormState,
  form: FormData,
): Promise<PostFormState> {
  const { brand } = await requireBrand(brandId);
  const intent = String(form.get("intent") ?? "draft");
  const caption = String(form.get("caption") ?? "").trim();
  const accountIds = form.getAll("accounts").map(String);
  const when = String(form.get("scheduledAt") ?? "");
  const files = form.getAll("images").filter((f): f is File => f instanceof File && f.size > 0);
  const keepMedia = form.getAll("keepMedia").map(String);

  const existing = postId
    ? await db.post.findFirst({ where: { id: postId, brandId }, include: { media: true } })
    : null;
  if (postId && !existing) return { error: "Post não encontrado" };
  if (existing && (existing.status === "PUBLISHED" || existing.status === "PUBLISHING")) {
    return { error: "Este post já foi publicado e não pode ser editado" };
  }

  const accounts = await db.socialAccount.findMany({ where: { brandId, id: { in: accountIds } } });
  const keptMedia = existing?.media.filter((m) => keepMedia.includes(m.id)) ?? [];
  const imageCount = keptMedia.length + files.length;

  for (const f of files) {
    if (!ALLOWED_IMAGE_TYPES.includes(f.type)) return { error: `"${f.name}" não é JPG, PNG ou WEBP` };
    if (f.size > MAX_IMAGE_BYTES) return { error: `"${f.name}" passa de 8 MB` };
  }
  if (imageCount > MAX_IMAGES) return { error: `Use no máximo ${MAX_IMAGES} imagens` };

  let scheduledAt: Date | null = null;
  if (intent !== "draft") {
    if (!caption && imageCount === 0) return { error: "Escreva um texto ou adicione uma imagem" };
    if (accounts.length === 0) return { error: "Escolha pelo menos uma conta" };
    if (accounts.some((a) => a.network === "INSTAGRAM") && imageCount === 0) {
      return { error: "O Instagram exige pelo menos uma imagem" };
    }
    if (caption.length > IG_CAPTION_LIMIT && accounts.some((a) => a.network === "INSTAGRAM")) {
      return { error: `A legenda do Instagram tem limite de ${IG_CAPTION_LIMIT} caracteres` };
    }
    if (intent === "schedule") {
      if (!when) return { error: "Escolha a data e o horário" };
      scheduledAt = zonedToUtc(when, brand.timezone);
      if (scheduledAt.getTime() < Date.now() - 60_000) return { error: "Esse horário já passou" };
    } else {
      scheduledAt = new Date();
    }
  } else if (when) {
    scheduledAt = zonedToUtc(when, brand.timezone);
  }

  const status = intent === "draft" ? "DRAFT" : "SCHEDULED";
  const saved = await db.$transaction(async (tx) => {
    const post = existing
      ? await tx.post.update({ where: { id: existing.id }, data: { caption, scheduledAt, status } })
      : await tx.post.create({ data: { brandId, caption, scheduledAt, status } });
    await tx.media.deleteMany({ where: { postId: post.id, id: { notIn: keptMedia.map((m) => m.id) } } });
    await tx.postTarget.deleteMany({ where: { postId: post.id, accountId: { notIn: accounts.map((a) => a.id) } } });
    for (const a of accounts) {
      await tx.postTarget.upsert({
        where: { postId_accountId: { postId: post.id, accountId: a.id } },
        create: { postId: post.id, accountId: a.id, status: "SCHEDULED" },
        update: { status: "SCHEDULED", error: null },
      });
    }
    return post;
  });

  // Ordem das imagens: as mantidas primeiro, depois as novas.
  for (const [i, m] of keptMedia.entries()) await db.media.update({ where: { id: m.id }, data: { position: i } });
  for (const [i, f] of files.entries()) {
    const key = await saveUpload(brandId, f);
    await db.media.create({ data: { postId: saved.id, type: "IMAGE", url: key, position: keptMedia.length + i } });
  }

  if (intent === "now") await publishPost(saved.id);

  revalidatePath(`/dashboard/brands/${brandId}`, "layout");
  redirect(`/dashboard/brands/${brandId}/posts/${saved.id}`);
}

export async function deletePost(brandId: string, postId: string) {
  await requireBrand(brandId);
  await db.post.deleteMany({ where: { id: postId, brandId, status: { not: "PUBLISHING" } } });
  revalidatePath(`/dashboard/brands/${brandId}`, "layout");
  redirect(`/dashboard/brands/${brandId}/calendar`);
}

// Tenta de novo só as contas que falharam.
export async function retryPost(brandId: string, postId: string) {
  await requireBrand(brandId);
  const post = await db.post.findFirst({ where: { id: postId, brandId, status: "FAILED" } });
  if (post) {
    await db.postTarget.updateMany({ where: { postId, status: "FAILED" }, data: { status: "SCHEDULED", error: null } });
    await db.post.update({ where: { id: postId }, data: { status: "SCHEDULED" } });
    await publishPost(postId);
  }
  revalidatePath(`/dashboard/brands/${brandId}`, "layout");
  redirect(`/dashboard/brands/${brandId}/posts/${postId}`);
}
