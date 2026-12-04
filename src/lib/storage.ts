import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Armazenamento local de mídia (pasta ./uploads). Na hospedagem, trocar por S3/R2.
const ROOT = path.resolve(process.env.UPLOAD_DIR || "uploads");

const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
};
export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const ALLOWED_VIDEO_TYPES = ["video/mp4", "video/quicktime"];
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // limite do Instagram
export const MAX_VIDEO_BYTES = 300 * 1024 * 1024; // limite de Reels do Instagram

export async function saveUpload(brandId: string, file: File): Promise<string> {
  const ext = EXT[file.type];
  if (!ext) throw new Error("Formato de arquivo não suportado");
  const key = `${brandId}/${randomUUID()}.${ext}`;
  const full = path.join(ROOT, key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, Buffer.from(await file.arrayBuffer()));
  return key;
}

export async function readUpload(key: string): Promise<{ data: Buffer; type: string }> {
  const full = path.resolve(ROOT, key);
  if (!full.startsWith(ROOT + path.sep)) throw new Error("Caminho inválido");
  const ext = path.extname(full).slice(1);
  const type = Object.entries(EXT).find(([, e]) => e === ext)?.[0] ?? "application/octet-stream";
  return { data: await readFile(full), type };
}
