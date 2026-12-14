import "server-only";
import { graphGet, graphPost } from "./graph";

// key: caminho do arquivo enviado (usado para gerar o link público, quando preciso).
export type PublishImage = { data: Buffer; type: string; key?: string };

// Gera a URL pública de onde o Instagram baixa a foto ou o vídeo.
export type MediaUrlFn = (media: PublishImage) => Promise<string>;

async function uploadPagePhoto(pageId: string, token: string, img: PublishImage, extra: Record<string, string>) {
  const form = new FormData();
  form.set("access_token", token);
  for (const [k, v] of Object.entries(extra)) form.set(k, v);
  form.set("source", new Blob([new Uint8Array(img.data)], { type: img.type }), "image");
  return graphPost<{ id: string; post_id?: string }>(`/${pageId}/photos`, form);
}

// Publica na Página do Facebook. Retorna o id do post criado.
export async function publishToFacebook(pageId: string, token: string, caption: string, images: PublishImage[]) {
  if (images.length === 0) {
    const r = await graphPost<{ id: string }>(`/${pageId}/feed`, { access_token: token, message: caption });
    return r.id;
  }
  if (images.length === 1) {
    const r = await uploadPagePhoto(pageId, token, images[0], { caption });
    return r.post_id ?? r.id;
  }
  // Várias imagens: sobe cada uma sem publicar e cria um post com todas.
  const ids: string[] = [];
  for (const img of images) ids.push((await uploadPagePhoto(pageId, token, img, { published: "false" })).id);
  const body: Record<string, string> = { access_token: token, message: caption };
  ids.forEach((id, i) => (body[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id })));
  const r = await graphPost<{ id: string }>(`/${pageId}/feed`, body);
  return r.id;
}

// O Instagram precisa baixar a imagem de uma URL pública. Como o site pode estar
// rodando no computador (localhost), subimos a imagem na Página vinculada sem
// publicar e usamos o endereço que o próprio Facebook gera.
export async function publicImageUrl(pageId: string, token: string, img: PublishImage) {
  const { id } = await uploadPagePhoto(pageId, token, img, { published: "false", temporary: "true" });
  const photo = await graphGet<{ images: { source: string; width: number }[] }>(`/${id}`, {
    access_token: token,
    fields: "images",
  });
  const best = [...photo.images].sort((a, b) => b.width - a.width)[0];
  if (!best) throw new Error("Não foi possível preparar a imagem para o Instagram");
  return best.source;
}

async function waitContainer(id: string, token: string, attempts = 20) {
  for (let i = 0; i < attempts; i++) {
    const r = await graphGet<{ status_code?: string; status?: string }>(`/${id}`, {
      access_token: token,
      fields: "status_code,status",
    });
    if (r.status_code === "FINISHED" || r.status_code === undefined) return;
    if (r.status_code === "ERROR" || r.status_code === "EXPIRED") {
      throw new Error(`Instagram recusou a mídia: ${r.status ?? r.status_code}`);
    }
    await new Promise((res) => setTimeout(res, Number(process.env.META_POLL_MS ?? 3000)));
  }
  throw new Error("Instagram demorou demais para processar a mídia");
}

// Publica no Instagram profissional. Retorna o id da mídia publicada.
export async function publishToInstagram(
  igId: string,
  token: string,
  caption: string,
  images: PublishImage[],
  urlFor: MediaUrlFn,
) {
  if (images.length === 0) throw new Error("O Instagram exige pelo menos uma imagem");
  const urls: string[] = [];
  for (const img of images) urls.push(await urlFor(img));

  let creationId: string;
  if (urls.length === 1) {
    creationId = (await graphPost<{ id: string }>(`/${igId}/media`, { access_token: token, image_url: urls[0], caption })).id;
  } else {
    const children: string[] = [];
    for (const url of urls) {
      const c = await graphPost<{ id: string }>(`/${igId}/media`, {
        access_token: token,
        image_url: url,
        is_carousel_item: "true",
      });
      children.push(c.id);
    }
    for (const c of children) await waitContainer(c, token);
    creationId = (
      await graphPost<{ id: string }>(`/${igId}/media`, {
        access_token: token,
        media_type: "CAROUSEL",
        children: children.join(","),
        caption,
      })
    ).id;
  }
  await waitContainer(creationId, token);
  const r = await graphPost<{ id: string }>(`/${igId}/media_publish`, { access_token: token, creation_id: creationId });
  return r.id;
}

export type PublishVideo = PublishImage;

// Envia o binário do vídeo para a URL de upload "resumable" da Meta.
async function uploadBinary(url: string, token: string, video: PublishVideo) {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `OAuth ${token}`,
      offset: "0",
      file_size: String(video.data.length),
      "Content-Type": "application/octet-stream",
    },
    body: new Uint8Array(video.data),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error || json.success === false) {
    throw new Error(`Falha ao enviar o vídeo: ${json.error?.message ?? json.debug_info?.message ?? res.statusText}`);
  }
}

// Vídeo no Facebook: como Reel (video_reels) ou como vídeo comum na Página.
export async function publishFacebookVideo(
  pageId: string,
  token: string,
  caption: string,
  video: PublishVideo,
  asReel: boolean,
) {
  if (!asReel) {
    const form = new FormData();
    form.set("access_token", token);
    form.set("description", caption);
    form.set("source", new Blob([new Uint8Array(video.data)], { type: video.type }), "video");
    return (await graphPost<{ id: string }>(`/${pageId}/videos`, form)).id;
  }
  const start = await graphPost<{ video_id: string; upload_url: string }>(`/${pageId}/video_reels`, {
    access_token: token,
    upload_phase: "start",
  });
  await uploadBinary(start.upload_url, token, video);
  await graphPost(`/${pageId}/video_reels`, {
    access_token: token,
    upload_phase: "finish",
    video_id: start.video_id,
    video_state: "PUBLISHED",
    description: caption,
  });
  return start.video_id;
}

// Reel no Instagram. Com o token da Página: upload direto (não precisa de URL pública).
// Com o login do Instagram: o Instagram baixa o vídeo de videoUrl (link público).
// coverUrl: endereço público da imagem de capa (opcional).
export async function publishInstagramReel(
  igId: string,
  token: string,
  caption: string,
  video: PublishVideo,
  coverUrl?: string,
  videoUrl?: string,
) {
  const cover: Record<string, string> = coverUrl ? { cover_url: coverUrl } : {};
  let containerId: string;
  if (videoUrl) {
    containerId = (
      await graphPost<{ id: string }>(`/${igId}/media`, { access_token: token, media_type: "REELS", video_url: videoUrl, caption, ...cover })
    ).id;
  } else {
    const container = await graphPost<{ id: string; uri: string }>(`/${igId}/media`, {
      access_token: token,
      media_type: "REELS",
      upload_type: "resumable",
      caption,
      ...cover,
    });
    await uploadBinary(container.uri, token, video);
    containerId = container.id;
  }
  await waitContainer(containerId, token, 60); // vídeos podem levar alguns minutos
  return (await graphPost<{ id: string }>(`/${igId}/media_publish`, { access_token: token, creation_id: containerId })).id;
}

// Capa personalizada de um vídeo ou Reel da Página do Facebook.
export async function setFacebookVideoThumbnail(videoId: string, token: string, img: PublishImage) {
  const form = new FormData();
  form.set("access_token", token);
  form.set("is_preferred", "true");
  form.set("source", new Blob([new Uint8Array(img.data)], { type: img.type }), "cover");
  await graphPost(`/${videoId}/thumbnails`, form);
}

// Primeiro comentário (funciona para posts do Facebook e mídias do Instagram).
export async function postComment(objectId: string, token: string, message: string) {
  await graphPost(`/${objectId}/comments`, { access_token: token, message });
}

// Story no Instagram: uma imagem (via URL pública) ou um vídeo (upload direto com o
// token da Página, ou URL pública com o login do Instagram: directVideo = false).
export async function publishInstagramStory(
  igId: string,
  token: string,
  media: PublishImage,
  isVideo: boolean,
  urlFor: MediaUrlFn,
  directVideo: boolean,
) {
  let containerId: string;
  if (isVideo && directVideo) {
    const c = await graphPost<{ id: string; uri: string }>(`/${igId}/media`, {
      access_token: token,
      media_type: "STORIES",
      upload_type: "resumable",
    });
    await uploadBinary(c.uri, token, media);
    containerId = c.id;
  } else {
    const url = await urlFor(media);
    containerId = (
      await graphPost<{ id: string }>(`/${igId}/media`, {
        access_token: token,
        media_type: "STORIES",
        [isVideo ? "video_url" : "image_url"]: url,
      })
    ).id;
  }
  await waitContainer(containerId, token, isVideo ? 60 : 20);
  return (await graphPost<{ id: string }>(`/${igId}/media_publish`, { access_token: token, creation_id: containerId })).id;
}

// Story na Página do Facebook: foto (photo_stories) ou vídeo (video_stories em 3 fases).
export async function publishFacebookStory(pageId: string, token: string, media: PublishImage, isVideo: boolean) {
  if (!isVideo) {
    const { id } = await uploadPagePhoto(pageId, token, media, { published: "false" });
    const r = await graphPost<{ post_id?: string; id?: string }>(`/${pageId}/photo_stories`, { access_token: token, photo_id: id });
    return r.post_id ?? r.id ?? id;
  }
  const start = await graphPost<{ video_id: string; upload_url: string }>(`/${pageId}/video_stories`, {
    access_token: token,
    upload_phase: "start",
  });
  await uploadBinary(start.upload_url, token, media);
  const r = await graphPost<{ post_id?: string }>(`/${pageId}/video_stories`, {
    access_token: token,
    upload_phase: "finish",
    video_id: start.video_id,
  });
  return r.post_id ?? start.video_id;
}
