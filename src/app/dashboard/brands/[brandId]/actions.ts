"use server";

import type { Network } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireBrand } from "@/lib/access";
import { db } from "@/lib/db";
import { publishPost } from "@/lib/publisher";
import {
  ALLOWED_IMAGE_TYPES,
  ALLOWED_VIDEO_TYPES,
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  saveUpload,
} from "@/lib/storage";
import { zonedToUtc } from "@/lib/time";
import { LIMITS, YT_PRIVACY, countHashtags } from "./limits";

export type PostFormState = { error?: string } | undefined;

const MAX_IMAGES = 10;

function safeReturn(brandId: string, value: FormDataEntryValue | null, fallback: string) {
  const v = typeof value === "string" ? value : "";
  return v.startsWith(`/dashboard/brands/${brandId}/`) ? v : fallback;
}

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
  const customize = form.get("customize") === "1";
  const netCaption: Partial<Record<Network, string>> = customize
    ? {
        FACEBOOK: String(form.get("caption_FACEBOOK") ?? "").trim(),
        INSTAGRAM: String(form.get("caption_INSTAGRAM") ?? "").trim(),
        YOUTUBE: String(form.get("caption_YOUTUBE") ?? "").trim(),
      }
    : {};
  const kindOf = (n: Network) => {
    const v = form.get(`kind_${n}`);
    if (n === "YOUTUBE") return v === "VIDEO" ? "VIDEO" : "SHORT";
    return v === "REEL" || v === "STORY" ? v : "POST";
  };
  const ytTitle = String(form.get("title_YOUTUBE") ?? "").trim();
  const ytPrivacyRaw = String(form.get("privacy_YOUTUBE") ?? "");
  const ytPrivacy = YT_PRIVACY.some((p) => p.value === ytPrivacyRaw) ? ytPrivacyRaw : "public";
  const firstComment = String(form.get("firstComment") ?? "").trim() || null;
  // Comentário próprio de cada rede (vazio = usa o comentário principal).
  const netComment = (n: Network) => (customize ? String(form.get(`comment_${n}`) ?? "").trim() : "") || null;
  // Capa por rede: arquivo novo, manter a atual ou nenhuma.
  const coverFile = (n: Network) => {
    const f = form.get(`cover_${n}`);
    return f instanceof File && f.size > 0 ? f : null;
  };
  const keepCover = (n: Network) => form.get(`keepCover_${n}`) === "1";
  const notes = String(form.get("notes") ?? "").trim() || null;
  const accountIds = form.getAll("accounts").map(String);
  const when = String(form.get("scheduledAt") ?? "");
  const files = form.getAll("media").filter((f): f is File => f instanceof File && f.size > 0);
  const keepMedia = form.getAll("keepMedia").map(String);
  const back = safeReturn(brandId, form.get("returnTo"), `/dashboard/brands/${brandId}/calendar`);

  const existing = postId
    ? await db.post.findFirst({ where: { id: postId, brandId }, include: { media: true, targets: { include: { account: true } } } })
    : null;
  if (postId && !existing) return { error: "Post não encontrado" };
  if (existing && (existing.status === "PUBLISHED" || existing.status === "PUBLISHING")) {
    return { error: "Este post já foi publicado e não pode ser editado" };
  }

  const accounts = await db.socialAccount.findMany({ where: { brandId, id: { in: accountIds } } });
  const keptMedia = existing?.media.filter((m) => keepMedia.includes(m.id)) ?? [];

  for (const f of files) {
    const isImg = ALLOWED_IMAGE_TYPES.includes(f.type);
    const isVid = ALLOWED_VIDEO_TYPES.includes(f.type);
    if (!isImg && !isVid) return { error: `"${f.name}" não é imagem (JPG, PNG, WEBP) nem vídeo (MP4, MOV)` };
    if (isImg && f.size > MAX_IMAGE_BYTES) return { error: `"${f.name}" passa de 8 MB` };
    if (isVid && f.size > MAX_VIDEO_BYTES) return { error: `"${f.name}" passa de 300 MB` };
  }
  for (const n of ["FACEBOOK", "INSTAGRAM", "YOUTUBE"] as Network[]) {
    const f = coverFile(n);
    if (!f) continue;
    if (!ALLOWED_IMAGE_TYPES.includes(f.type)) return { error: `A capa do ${LIMITS[n].label} precisa ser uma imagem JPG, PNG ou WEBP` };
    if (f.size > MAX_IMAGE_BYTES) return { error: `A capa do ${LIMITS[n].label} passa de 8 MB` };
  }
  const videos = keptMedia.filter((m) => m.type === "VIDEO").length + files.filter((f) => f.type.startsWith("video/")).length;
  const imageCount = keptMedia.length + files.length - videos;
  if (videos > 1) return { error: "Use apenas um vídeo por post" };
  if (videos && imageCount) return { error: "Não dá para misturar vídeo e imagens no mesmo post" };
  if (imageCount > MAX_IMAGES) return { error: `Use no máximo ${MAX_IMAGES} imagens` };
  const hasMedia = videos + imageCount > 0;

  let scheduledAt: Date | null = null;
  if (intent !== "draft") {
    if (accounts.length === 0) return { error: "Escolha pelo menos uma conta" };
    for (const net of new Set(accounts.map((a) => a.network))) {
      const text = netCaption[net] || caption;
      const kind = kindOf(net);
      const L = LIMITS[net].label;
      if (kind === "REEL" && (videos !== 1 || imageCount)) return { error: `${L} Reel precisa de exatamente 1 vídeo` };
      if (kind === "STORY" && videos + imageCount !== 1) return { error: `${L} Story precisa de exatamente 1 imagem ou 1 vídeo` };
      if (kind === "POST" && net === "INSTAGRAM" && (imageCount === 0 || videos)) {
        return { error: "Instagram Feed precisa de imagens (vídeo vai como Reel)" };
      }
      if (kind === "POST" && net === "FACEBOOK" && !text && !hasMedia) return { error: "Escreva um texto ou adicione uma mídia" };
      if (net === "YOUTUBE") {
        if (videos !== 1 || imageCount) return { error: "YouTube precisa de exatamente 1 vídeo (sem imagens)" };
        if (!ytTitle) return { error: "Escreva o título do vídeo do YouTube" };
        if (ytTitle.length > LIMITS.YOUTUBE.title) return { error: `O título do YouTube passa de ${LIMITS.YOUTUBE.title} caracteres` };
        if (/[<>]/.test(ytTitle + text)) return { error: "O YouTube não aceita os caracteres < e > no título nem na descrição" };
      }
      if (kind !== "STORY") {
        if (text.length > LIMITS[net].chars) return { error: `O texto passa do limite de ${LIMITS[net].chars} caracteres do ${L}` };
        if (net === "INSTAGRAM" && countHashtags(text) > LIMITS.INSTAGRAM.hashtags) return { error: "O Instagram aceita no máximo 30 hashtags" };
      }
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

  // Capas: salva os arquivos novos antes da transação.
  const covers: Partial<Record<Network, string | null>> = {};
  for (const n of new Set(accounts.map((a) => a.network))) {
    const f = coverFile(n);
    if (f) covers[n] = await saveUpload(brandId, f);
    else if (keepCover(n)) covers[n] = existing?.targets.find((t) => t.account.network === n && t.coverUrl)?.coverUrl ?? null;
    else covers[n] = null;
  }

  const status = intent === "draft" ? "DRAFT" : "SCHEDULED";
  const saved = await db.$transaction(async (tx) => {
    const data = { caption, scheduledAt, status, firstComment, notes } as const;
    const post = existing
      ? await tx.post.update({ where: { id: existing.id }, data })
      : await tx.post.create({ data: { brandId, ...data } });
    await tx.media.deleteMany({ where: { postId: post.id, id: { notIn: keptMedia.map((m) => m.id) } } });
    await tx.postTarget.deleteMany({ where: { postId: post.id, accountId: { notIn: accounts.map((a) => a.id) } } });
    for (const a of accounts) {
      const fields = {
        status: "SCHEDULED" as const,
        error: null,
        caption: netCaption[a.network] || null,
        kind: kindOf(a.network),
        title: a.network === "YOUTUBE" ? ytTitle || null : null,
        privacy: a.network === "YOUTUBE" ? ytPrivacy : null,
        firstComment: netComment(a.network),
        coverUrl: videos ? (covers[a.network] ?? null) : null,
      } as const;
      await tx.postTarget.upsert({
        where: { postId_accountId: { postId: post.id, accountId: a.id } },
        create: { postId: post.id, accountId: a.id, ...fields },
        update: fields,
      });
    }
    return post;
  });

  // Ordem da mídia: a mantida primeiro, depois a nova.
  for (const [i, m] of keptMedia.entries()) await db.media.update({ where: { id: m.id }, data: { position: i } });
  for (const [i, f] of files.entries()) {
    const key = await saveUpload(brandId, f);
    await db.media.create({
      data: {
        postId: saved.id,
        type: f.type.startsWith("video/") ? "VIDEO" : "IMAGE",
        url: key,
        position: keptMedia.length + i,
      },
    });
  }

  if (intent === "now") await publishPost(saved.id);

  revalidatePath(`/dashboard/brands/${brandId}`, "layout");
  // Publicar agora: mostra o resultado; nos outros casos volta para onde estava.
  redirect(intent === "now" ? `/dashboard/brands/${brandId}/posts/${saved.id}` : back);
}

// Arrastar no calendário: muda data/hora (no fuso da marca).
export async function reschedulePost(brandId: string, postId: string, local: string): Promise<PostFormState> {
  const { brand } = await requireBrand(brandId);
  const post = await db.post.findFirst({ where: { id: postId, brandId } });
  if (!post) return { error: "Post não encontrado" };
  if (post.status === "PUBLISHED" || post.status === "PUBLISHING") return { error: "Post já publicado" };
  const at = zonedToUtc(local, brand.timezone);
  if (post.status !== "DRAFT" && at.getTime() < Date.now()) return { error: "Esse horário já passou" };
  await db.post.update({
    where: { id: postId },
    data: { scheduledAt: at, ...(post.status === "FAILED" ? { status: "DRAFT" } : {}) },
  });
  revalidatePath(`/dashboard/brands/${brandId}`, "layout");
  return undefined;
}

export async function deletePost(brandId: string, postId: string, form?: FormData) {
  await requireBrand(brandId);
  await db.post.deleteMany({ where: { id: postId, brandId, status: { not: "PUBLISHING" } } });
  revalidatePath(`/dashboard/brands/${brandId}`, "layout");
  redirect(safeReturn(brandId, form?.get("returnTo") ?? null, `/dashboard/brands/${brandId}/calendar`));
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

// Busca agora as métricas de todas as contas da marca (botão "Atualizar" do Resumo).
// "Este ano": busca o histórico desde 1º de janeiro em segundo plano.
export async function requestYearHistory(brandId: string) {
  await requireBrand(brandId);
  const { requestHistory, yearStart } = await import("@/lib/metrics");
  await requestHistory(brandId, yearStart());
  revalidatePath(`/dashboard/brands/${brandId}/overview`);
}

export async function refreshMetrics(brandId: string) {
  await requireBrand(brandId);
  const { syncBrand } = await import("@/lib/metrics");
  await syncBrand(brandId);
  revalidatePath(`/dashboard/brands/${brandId}/overview`);
}
