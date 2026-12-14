import "server-only";
import { SignJWT, jwtVerify } from "jose";

// Link público e temporário para um arquivo enviado. O Instagram conectado pelo login
// do Instagram baixa as fotos e vídeos de uma URL pública (não aceita envio direto).
const secret = () => new TextEncoder().encode(process.env.SESSION_SECRET);

export function publicBaseUrl() {
  const base = (process.env.APP_URL || "").replace(/\/$/, "");
  if (!base || /\/\/(localhost|127\.|0\.0\.0\.0|192\.168\.|10\.)/.test(base)) return null;
  return base;
}

export async function publicMediaUrl(key: string) {
  const base = publicBaseUrl();
  if (!base) return null;
  const token = await new SignJWT({ key, use: "public-media" })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("6h")
    .sign(secret());
  const ext = key.split(".").pop() ?? "bin";
  return `${base}/api/public-media/${token}.${ext}`;
}

export async function keyFromPublicToken(token: string) {
  const { payload } = await jwtVerify(token.replace(/\.[a-z0-9]+$/i, ""), secret());
  if (payload.use !== "public-media" || typeof payload.key !== "string") throw new Error("token inválido");
  return payload.key;
}
