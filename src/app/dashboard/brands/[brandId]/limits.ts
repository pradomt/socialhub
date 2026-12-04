// Limites das redes, usados no editor (ao vivo) e no servidor.
export const LIMITS = {
  FACEBOOK: { label: "Facebook", chars: 16192, hashtags: Infinity },
  INSTAGRAM: { label: "Instagram", chars: 2200, hashtags: 30 },
  // No YouTube o texto vira a descrição; o título é separado.
  YOUTUBE: { label: "YouTube", chars: 5000, hashtags: Infinity, title: 100 },
} as const;

export const YT_PRIVACY = [
  { value: "public", label: "Público" },
  { value: "unlisted", label: "Não listado" },
  { value: "private", label: "Privado" },
] as const;

export function countHashtags(text: string) {
  return (text.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;
}
