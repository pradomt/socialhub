// Limites das redes, usados no editor (ao vivo) e no servidor.
export const LIMITS = {
  FACEBOOK: { label: "Facebook", chars: 16192, hashtags: Infinity },
  INSTAGRAM: { label: "Instagram", chars: 2200, hashtags: 30 },
} as const;

export function countHashtags(text: string) {
  return (text.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;
}
