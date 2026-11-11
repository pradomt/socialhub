import type { Network, PostStatus, TargetKind } from "@prisma/client";

export function networkLabel(n: Network) {
  return n === "INSTAGRAM" ? "Instagram" : n === "YOUTUBE" ? "YouTube" : "Facebook";
}

export const KIND_LABEL: Record<TargetKind, string> = { POST: "Post", REEL: "Reel", STORY: "Story", SHORT: "Short", VIDEO: "Vídeo" };

// Cores fixas por rede nos gráficos (sempre a mesma cor para a mesma rede).
export const NET_COLOR: Record<Network, string> = { FACEBOOK: "#2a78d6", INSTAGRAM: "#eb6834", YOUTUBE: "#1baf7a" };

export function AccountAvatar({ account, size = 8 }: { account: { avatarUrl: string | null; name: string }; size?: 6 | 8 }) {
  const cls = size === 6 ? "h-6 w-6" : "h-8 w-8";
  return account.avatarUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={account.avatarUrl} alt="" className={`${cls} shrink-0 rounded-full object-cover`} />
  ) : (
    <div className={`${cls} shrink-0 rounded-full bg-slate-200`} />
  );
}

export const STATUS: Record<PostStatus, { label: string; cls: string }> = {
  DRAFT: { label: "Rascunho", cls: "bg-slate-100 text-slate-700" },
  SCHEDULED: { label: "Agendado", cls: "bg-indigo-50 text-indigo-700" },
  PUBLISHING: { label: "Publicando", cls: "bg-amber-50 text-amber-700" },
  PUBLISHED: { label: "Publicado", cls: "bg-green-50 text-green-700" },
  FAILED: { label: "Falhou", cls: "bg-red-50 text-red-700" },
};

export function StatusBadge({ status }: { status: PostStatus }) {
  const s = STATUS[status];
  return <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${s.cls}`}>{s.label}</span>;
}
