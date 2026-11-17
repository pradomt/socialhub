"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useMemo, useState } from "react";
import type { PostFormState } from "./actions";
import { LIMITS, YT_PRIVACY, countHashtags } from "./limits";

type Net = "FACEBOOK" | "INSTAGRAM" | "YOUTUBE";
type Account = { id: string; name: string; network: Net; avatarUrl: string | null };
type ExistingMedia = { id: string; src: string; kind: "IMAGE" | "VIDEO" };

export type ComposerInitial = {
  caption: string;
  captions: Partial<Record<Net, string>>;
  accountIds: string[];
  scheduledAt: string;
  media: ExistingMedia[];
  firstComment: string;
  comments: Partial<Record<Net, string>>;
  covers: Partial<Record<Net, string>>; // endereço da capa já salva
  notes: string;
  kinds: Partial<Record<Net, Kind>>;
  ytTitle: string;
  ytPrivacy: string;
};

export type Kind = "POST" | "REEL" | "STORY" | "SHORT" | "VIDEO";

// Tipos de publicação por rede (rótulo e o que cada um exige).
const KINDS: Record<Net, { value: Kind; label: string; hint: string }[]> = {
  INSTAGRAM: [
    { value: "POST", label: "Feed", hint: "1 a 10 imagens (2+ vira carrossel)" },
    { value: "REEL", label: "Reel", hint: "1 vídeo vertical" },
    { value: "STORY", label: "Story", hint: "1 imagem ou 1 vídeo, sem legenda" },
  ],
  FACEBOOK: [
    { value: "POST", label: "Post", hint: "texto, fotos ou 1 vídeo" },
    { value: "REEL", label: "Reel", hint: "1 vídeo vertical" },
    { value: "STORY", label: "Story", hint: "1 imagem ou 1 vídeo, sem legenda" },
  ],
  YOUTUBE: [
    { value: "SHORT", label: "Short", hint: "1 vídeo vertical de até 3 min" },
    { value: "VIDEO", label: "Vídeo", hint: "1 vídeo (horizontal ou longo)" },
  ],
};

type Props = {
  action: (state: PostFormState, form: FormData) => Promise<PostFormState>;
  accounts: Account[];
  initial: ComposerInitial;
  returnTo: string;
  closeHref?: string; // quando aberto como janela sobre o calendário
  title: string;
};

const NETS: Net[] = ["INSTAGRAM", "FACEBOOK", "YOUTUBE"];

type Cover = { file?: File; src?: string };

// Onde dá para escolher a capa do vídeo.
const coverAllowed = (n: Net, k: Kind) => k !== "STORY" && (n !== "INSTAGRAM" || k === "REEL");

export function Composer({ action, accounts, initial, returnTo, closeHref, title }: Props) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(action, undefined);
  const [selected, setSelected] = useState<string[]>(initial.accountIds);
  const [caption, setCaption] = useState(initial.caption);
  const [captions, setCaptions] = useState<Partial<Record<Net, string>>>(initial.captions);
  const [comments, setComments] = useState<Partial<Record<Net, string>>>(initial.comments);
  const [covers, setCovers] = useState<Partial<Record<Net, Cover>>>(
    Object.fromEntries(Object.entries(initial.covers).map(([n, src]) => [n, { src }])),
  );
  const [netTab, setNetTab] = useState<Net>("INSTAGRAM");
  const [kept, setKept] = useState<ExistingMedia[]>(initial.media);
  const [files, setFiles] = useState<File[]>([]);
  const [when, setWhen] = useState(initial.scheduledAt);
  const [firstComment, setFirstComment] = useState(initial.firstComment);
  const [notes, setNotes] = useState(initial.notes);
  const [kinds, setKinds] = useState<Record<Net, Kind>>({
    INSTAGRAM: initial.kinds.INSTAGRAM ?? "POST",
    FACEBOOK: initial.kinds.FACEBOOK ?? "POST",
    YOUTUBE: initial.kinds.YOUTUBE ?? "SHORT",
  });
  const [ytTitle, setYtTitle] = useState(initial.ytTitle);
  const [ytPrivacy, setYtPrivacy] = useState(initial.ytPrivacy || "public");
  const [previewNet, setPreviewNet] = useState<Net>("INSTAGRAM");
  const [dirty, setDirty] = useState(false);
  const touch = <T,>(fn: (v: T) => void) => (v: T) => {
    setDirty(true);
    fn(v);
  };

  const newMedia = useMemo(
    () => files.map((f) => ({ src: URL.createObjectURL(f), kind: f.type.startsWith("video/") ? "VIDEO" : "IMAGE" }) as const),
    [files],
  );
  useEffect(() => () => newMedia.forEach((m) => URL.revokeObjectURL(m.src)), [newMedia]);
  const allMedia = [...kept, ...newMedia];
  const videoCount = allMedia.filter((m) => m.kind === "VIDEO").length;
  const imageCount = allMedia.length - videoCount;

  const chosen = accounts.filter((a) => selected.includes(a.id));
  const nets = NETS.filter((n) => chosen.some((a) => a.network === n));
  const textFor = (n: Net) => captions[n] || caption;
  const commentFor = (n: Net) => comments[n] || firstComment;
  // Endereço para mostrar a capa (arquivo novo vira um endereço temporário do navegador).
  const coverSrc = useMemo(() => {
    const out: Partial<Record<Net, string>> = {};
    for (const n of NETS) {
      const c = covers[n];
      if (c?.file) out[n] = URL.createObjectURL(c.file);
      else if (c?.src) out[n] = c.src;
    }
    return out;
  }, [covers]);
  useEffect(() => () => Object.values(coverSrc).forEach((s) => s?.startsWith("blob:") && URL.revokeObjectURL(s)), [coverSrc]);
  const activeTab = nets.includes(netTab) ? netTab : nets[0];

  // Validação ao vivo: erros bloqueiam agendar/publicar; rascunho sempre pode.
  const issues: string[] = [];
  if (chosen.length === 0) issues.push("Escolha pelo menos uma conta.");
  if (videoCount > 1) issues.push("Use apenas um vídeo por post.");
  if (videoCount && imageCount) issues.push("Não misture vídeo e imagens no mesmo post.");
  if (imageCount > 10) issues.push("Use no máximo 10 imagens.");
  for (const n of nets) {
    const t = textFor(n);
    const L = LIMITS[n].label;
    const k = kinds[n];
    if (k === "REEL" && (videoCount !== 1 || imageCount)) issues.push(`${L} Reel: adicione exatamente 1 vídeo (sem imagens).`);
    if (k === "STORY" && allMedia.length !== 1) issues.push(`${L} Story: use exatamente 1 imagem ou 1 vídeo.`);
    if (k === "POST" && n === "INSTAGRAM") {
      if (imageCount === 0) issues.push("Instagram Feed: adicione pelo menos uma imagem.");
      if (videoCount) issues.push("Instagram Feed: vídeo no Instagram é publicado como Reel. Mude o tipo para Reel.");
    }
    if (k === "POST" && n === "FACEBOOK" && !t && allMedia.length === 0) issues.push("Facebook Post: escreva um texto ou adicione uma mídia.");
    if (k !== "STORY" && t.length > LIMITS[n].chars) issues.push(`${L}: texto acima de ${LIMITS[n].chars} caracteres.`);
    if (k !== "STORY" && n === "INSTAGRAM" && countHashtags(t) > 30) issues.push("Instagram: no máximo 30 hashtags.");
    if (n === "YOUTUBE") {
      if (videoCount !== 1 || imageCount) issues.push("YouTube: adicione exatamente 1 vídeo (sem imagens).");
      if (!ytTitle.trim()) issues.push("YouTube: escreva o título do vídeo.");
      if (ytTitle.length > LIMITS.YOUTUBE.title) issues.push(`YouTube: título acima de ${LIMITS.YOUTUBE.title} caracteres.`);
      if (/[<>]/.test(ytTitle + t)) issues.push("YouTube: não use os caracteres < e > no título nem na descrição.");
    }
  }
  const pastDate = when && new Date(when).getTime() < Date.now() - 60_000;
  if (pastDate) issues.push("A data escolhida já passou.");

  const toggle = (id: string) => {
    setDirty(true);
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  };

  const close = () => {
    if (!closeHref) return;
    if (dirty && !confirm("Descartar as alterações deste post?")) return;
    setDirty(false);
    router.push(closeHref, { scroll: false });
  };
  useEffect(() => {
    if (!closeHref) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (dirty && !pending) e.preventDefault();
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [dirty, pending]);

  const activePreview = nets.includes(previewNet) ? previewNet : nets[0];

  return (
    // onSubmit (em vez de action) para o React não limpar o formulário quando há erro.
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        const data = new FormData(e.currentTarget, submitter);
        data.delete("mediaPicker");
        files.forEach((f) => data.append("media", f));
        for (const n of NETS) {
          data.delete(`coverPicker_${n}`);
          const c = covers[n];
          if (c?.file) data.append(`cover_${n}`, c.file);
          else if (c?.src) data.append(`keepCover_${n}`, "1");
        }
        setDirty(false);
        startTransition(() => formAction(data));
      }}
      className="flex max-h-[90vh] flex-col"
    >
      <input type="hidden" name="returnTo" value={returnTo} />
      <input type="hidden" name="customize" value="1" />

      <header className="flex items-center gap-3 border-b px-5 py-3">
        <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
        {closeHref ? (
          <button type="button" onClick={close} className="ml-auto rounded-md px-2 text-2xl leading-none text-slate-500 hover:bg-slate-100" aria-label="Fechar">
            ×
          </button>
        ) : (
          <Link href={returnTo} className="ml-auto text-sm text-slate-500 hover:underline">Voltar</Link>
        )}
      </header>

      <div className="grid flex-1 gap-0 overflow-y-auto lg:grid-cols-[1fr_360px]">
        <div className="space-y-5 p-5">
          {/* Contas */}
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-slate-900">Publicar em</legend>
            {accounts.length === 0 && <p className="text-sm text-slate-600">Conecte uma conta na aba Contas primeiro.</p>}
            <div className="flex flex-wrap gap-2">
              {accounts.map((a) => {
                const on = selected.includes(a.id);
                return (
                  <label
                    key={a.id}
                    className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm ${
                      on ? "border-indigo-600 bg-indigo-50 text-indigo-800" : "border-slate-300 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <input type="checkbox" name="accounts" value={a.id} checked={on} onChange={() => toggle(a.id)} className="sr-only" />
                    {a.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.avatarUrl} alt="" className="h-5 w-5 rounded-full" />
                    ) : null}
                    <span>{a.network === "INSTAGRAM" ? `@${a.name}` : a.name}</span>
                    <NetTag net={a.network} />
                  </label>
                );
              })}
            </div>
          </fieldset>

          {/* Tipo por rede */}
          {nets.length > 0 && (
            <div className="space-y-2 rounded-lg bg-slate-50 p-3">
              <span className="text-sm font-medium text-slate-900">Tipo de publicação</span>
              {nets.map((n) => (
                <div key={n} className="flex flex-wrap items-center gap-2 text-sm">
                  <input type="hidden" name={`kind_${n}`} value={kinds[n]} />
                  <span className="w-24 shrink-0 text-slate-700">
                    <NetTag net={n} /> {LIMITS[n].label}
                  </span>
                  <div className="flex overflow-hidden rounded-lg border bg-white">
                    {KINDS[n].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => touch(setKinds)({ ...kinds, [n]: opt.value })}
                        className={`px-3 py-1 ${kinds[n] === opt.value ? "bg-indigo-600 text-white" : "text-slate-700 hover:bg-slate-50"}`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <span className="text-xs text-slate-500">
                    {KINDS[n].find((o) => o.value === kinds[n])?.hint}
                    {n === "INSTAGRAM" && kinds[n] === "POST" && imageCount > 1 ? " · carrossel" : ""}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* YouTube: título e privacidade */}
          {nets.includes("YOUTUBE") && (
            <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_auto]">
              <label className="block space-y-1">
                <span className="flex items-center gap-1.5 text-sm font-medium text-slate-900">
                  <NetTag net="YOUTUBE" /> Título do vídeo
                </span>
                <input
                  name="title_YOUTUBE"
                  value={ytTitle}
                  onChange={(e) => touch(setYtTitle)(e.target.value)}
                  placeholder="Título que aparece no YouTube"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
                <span className={`block text-right text-xs ${ytTitle.length > LIMITS.YOUTUBE.title ? "text-red-600" : "text-slate-500"}`}>
                  {ytTitle.length}/{LIMITS.YOUTUBE.title}
                </span>
              </label>
              <label className="block space-y-1">
                <span className="text-sm font-medium text-slate-900">Visibilidade</span>
                <select
                  name="privacy_YOUTUBE"
                  value={ytPrivacy}
                  onChange={(e) => touch(setYtPrivacy)(e.target.value)}
                  className="block rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
                >
                  {YT_PRIVACY.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <p className="text-xs text-slate-500 sm:col-span-2">
                O texto do post vira a descrição do vídeo. Enquanto o projeto do Google não for auditado, o YouTube deixa os vídeos enviados como privados.
              </p>
            </div>
          )}

          {/* Texto */}
          <div className="space-y-2">
            <span className="text-sm font-medium text-slate-900">Texto principal</span>
            <CaptionBox name="caption" value={caption} onChange={touch(setCaption)} nets={nets.filter((n) => !captions[n])} placeholder="Escreva o texto do post..." />
          </div>

          {/* Mídia */}
          <div className="space-y-2">
            <span className="text-sm font-medium text-slate-900">Imagens ou vídeo</span>
            <div className="flex flex-wrap gap-2">
              {kept.map((m) => (
                <Thumb key={m.id} src={m.src} kind={m.kind} onRemove={() => touch(setKept)(kept.filter((x) => x.id !== m.id))}>
                  <input type="hidden" name="keepMedia" value={m.id} />
                </Thumb>
              ))}
              {newMedia.map((m, i) => (
                <Thumb key={m.src} src={m.src} kind={m.kind} isNew onRemove={() => touch(setFiles)(files.filter((_, j) => j !== i))} />
              ))}
              <label className="flex h-20 w-20 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 text-xs text-slate-500 hover:border-indigo-400 hover:text-indigo-600">
                <span className="text-xl">+</span>
                Adicionar
                <input
                  type="file"
                  name="mediaPicker"
                  accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime"
                  multiple
                  className="sr-only"
                  onChange={(e) => {
                    const picked = Array.from(e.target.files ?? []);
                    if (picked.length) touch(setFiles)([...files, ...picked]);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
            <p className="text-xs text-slate-500">
              Até 10 imagens (JPG, PNG, WEBP, 8 MB cada; mais de uma vira carrossel) ou 1 vídeo (MP4/MOV, até 300 MB).
            </p>
          </div>

          {/* Primeiro comentário e notas */}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-sm font-medium text-slate-900">Primeiro comentário principal</span>
              <textarea
                name="firstComment"
                value={firstComment}
                onChange={(e) => touch(setFirstComment)(e.target.value)}
                rows={3}
                placeholder={nets.includes("YOUTUBE") ? "Publicado logo após o post no Instagram e Facebook (não vale para o YouTube)" : "Publicado logo após o post (ex.: hashtags)"}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-sm font-medium text-slate-900">Notas internas</span>
              <textarea
                name="notes"
                value={notes}
                onChange={(e) => touch(setNotes)(e.target.value)}
                rows={3}
                placeholder="Só você vê. Não é publicado."
                className="w-full rounded-lg border border-amber-200 bg-amber-50/50 px-3 py-2 text-sm text-slate-900 focus:border-amber-400 focus:outline-none"
              />
            </label>
          </div>

          {/* Personalização por rede: texto, capa e comentário (como no Metricool) */}
          {nets.length > 0 && activeTab && (
            <div className="space-y-3 rounded-lg border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-slate-900">Personalizar por rede</span>
                <div className="flex gap-1">
                  {nets.map((n) => {
                    const custom = !!(captions[n] || comments[n] || covers[n]);
                    return (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setNetTab(n)}
                        className={`flex items-center gap-1 rounded-md px-3 py-1 text-sm ${activeTab === n ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-100"}`}
                      >
                        {LIMITS[n].label}
                        {custom && <span className={`h-1.5 w-1.5 rounded-full ${activeTab === n ? "bg-white" : "bg-indigo-500"}`} title="Personalizado" />}
                      </button>
                    );
                  })}
                </div>
                <span className="text-xs text-slate-500">Campos vazios usam o texto e o comentário principais.</span>
              </div>
              {nets.map((n) => {
                const story = kinds[n] === "STORY";
                const canCover = videoCount === 1 && coverAllowed(n, kinds[n]);
                return (
                  <div key={n} className={activeTab === n ? "space-y-3" : "hidden"}>
                    <div className="space-y-1">
                      <span className="text-xs font-medium text-slate-700">{n === "YOUTUBE" ? "Descrição" : "Legenda"} no {LIMITS[n].label}</span>
                      {story ? (
                        <p className="text-xs text-slate-500">Story não tem legenda.</p>
                      ) : (
                        <CaptionBox
                          name={`caption_${n}`}
                          value={captions[n] ?? ""}
                          onChange={(v) => touch(setCaptions)({ ...captions, [n]: v })}
                          nets={[n]}
                          placeholder={`Texto só para o ${LIMITS[n].label} (vazio = usa o texto principal)`}
                          fallbackLength={caption.length}
                        />
                      )}
                    </div>

                    <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-700">Primeiro comentário no {LIMITS[n].label}</span>
                        {story ? (
                          <p className="text-xs text-slate-500">Story não aceita comentários.</p>
                        ) : (
                          <textarea
                            name={`comment_${n}`}
                            value={comments[n] ?? ""}
                            onChange={(e) => touch(setComments)({ ...comments, [n]: e.target.value })}
                            rows={3}
                            placeholder={firstComment ? `Vazio = usa o principal: "${firstComment.slice(0, 40)}${firstComment.length > 40 ? "…" : ""}"` : "Comentário publicado logo depois do post"}
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                          />
                        )}
                      </label>

                      <div className="space-y-1">
                        <span className="text-xs font-medium text-slate-700">Capa no {LIMITS[n].label}</span>
                        {canCover ? (
                          <div className="flex items-start gap-2">
                            {coverSrc[n] ? (
                              <Thumb src={coverSrc[n]!} kind="IMAGE" isNew={!!covers[n]?.file} onRemove={() => touch(setCovers)({ ...covers, [n]: undefined })} />
                            ) : (
                              <div className="flex h-20 w-20 items-center justify-center rounded-lg bg-slate-100 text-center text-[11px] text-slate-500">quadro do vídeo</div>
                            )}
                            <div className="flex flex-col gap-1">
                              <label className="cursor-pointer rounded-md border px-2 py-1 text-xs text-slate-700 hover:bg-slate-50">
                                {coverSrc[n] ? "Trocar capa" : "Enviar capa"}
                                <input
                                  type="file"
                                  name={`coverPicker_${n}`}
                                  accept="image/jpeg,image/png,image/webp"
                                  className="sr-only"
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) touch(setCovers)({ ...covers, [n]: { file: f } });
                                    e.target.value = "";
                                  }}
                                />
                              </label>
                              {covers[n] && nets.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => touch(setCovers)(Object.fromEntries(nets.map((x) => [x, covers[n]])))}
                                  className="rounded-md px-2 py-1 text-left text-xs text-indigo-700 hover:bg-indigo-50"
                                >
                                  Usar nas outras redes
                                </button>
                              )}
                            </div>
                          </div>
                        ) : (
                          <p className="w-48 text-xs text-slate-500">
                            {videoCount !== 1 ? "Disponível quando o post tem 1 vídeo." : story ? "Story não tem capa." : "No Instagram, a capa vale para Reels."}
                          </p>
                        )}
                      </div>
                    </div>
                    {n === "YOUTUBE" && canCover && (
                      <p className="text-xs text-slate-500">No YouTube, a capa só é aceita em canais verificados, e nos Shorts o YouTube pode ignorá-la.</p>
                    )}
                  </div>
                );
              })}
              <p className="text-xs text-slate-500">
                As redes não permitem fixar comentários por integração. O comentário é publicado logo após o post, e você fixa pelo app se quiser.
              </p>
            </div>
          )}

          {/* Validação */}
          {(issues.length > 0 || state?.error) && (
            <ul className="space-y-1 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {state?.error && <li>• {state.error}</li>}
              {issues.map((i) => (
                <li key={i}>• {i}</li>
              ))}
            </ul>
          )}
        </div>

        {/* Prévia */}
        <aside className="space-y-3 border-t bg-slate-50 p-5 lg:border-l lg:border-t-0">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium text-slate-900">Prévia</h3>
            <div className="flex gap-1">
              {nets.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setPreviewNet(n)}
                  className={`rounded px-2 py-0.5 text-xs ${activePreview === n ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-200"}`}
                >
                  {LIMITS[n].label}
                </button>
              ))}
            </div>
          </div>
          {activePreview ? (
            <Preview
              kind={activePreview}
              account={chosen.find((a) => a.network === activePreview)!}
              caption={kinds[activePreview] === "STORY" ? "" : textFor(activePreview)}
              media={allMedia}
              firstComment={kinds[activePreview] === "STORY" ? "" : commentFor(activePreview)}
              cover={coverAllowed(activePreview, kinds[activePreview]) ? coverSrc[activePreview] : undefined}
              title={ytTitle}
              postKind={kinds[activePreview]}
            />
          ) : (
            <p className="text-sm text-slate-500">Escolha uma conta para ver a prévia.</p>
          )}
          <p className="text-xs text-slate-400">A prévia é uma aproximação. O resultado final depende de cada rede.</p>
        </aside>
      </div>

      <footer className="flex flex-wrap items-center gap-2 border-t bg-white px-5 py-3">
        <label className="flex items-center gap-2 text-sm text-slate-700">
          Data e hora
          <input
            type="datetime-local"
            name="scheduledAt"
            value={when}
            onChange={(e) => touch(setWhen)(e.target.value)}
            className={`rounded-lg border px-3 py-1.5 text-slate-900 ${pastDate ? "border-red-400" : "border-slate-300"}`}
          />
        </label>
        <span className="text-xs text-slate-400">Horário de Brasília</span>
        <div className="ml-auto flex flex-wrap gap-2">
          {pending && <span className="self-center text-sm text-slate-500">Salvando...</span>}
          <button name="intent" value="draft" disabled={pending} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60">
            Salvar rascunho
          </button>
          <button
            name="intent"
            value="now"
            disabled={pending || issues.some((i) => !i.startsWith("A data"))}
            className="rounded-lg border border-indigo-600 px-4 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-40"
          >
            Publicar agora
          </button>
          <button
            name="intent"
            value="schedule"
            disabled={pending || issues.length > 0 || !when}
            title={!when ? "Escolha a data e a hora" : undefined}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
          >
            Agendar
          </button>
        </div>
      </footer>
    </form>
  );
}

const TAG: Record<Net, { text: string; cls: string }> = {
  INSTAGRAM: { text: "IG", cls: "bg-pink-100 text-pink-700" },
  FACEBOOK: { text: "FB", cls: "bg-blue-100 text-blue-700" },
  YOUTUBE: { text: "YT", cls: "bg-red-100 text-red-700" },
};

function NetTag({ net }: { net: Net }) {
  return <span className={`rounded px-1 text-[10px] font-bold ${TAG[net].cls}`}>{TAG[net].text}</span>;
}

function CaptionBox({
  name,
  value,
  onChange,
  nets,
  placeholder,
  fallbackLength,
}: {
  name: string;
  value: string;
  onChange: (v: string) => void;
  nets: Net[];
  placeholder: string;
  fallbackLength?: number;
}) {
  const tags = countHashtags(value);
  return (
    <div>
      <textarea
        name={name}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={6}
        placeholder={placeholder}
        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
      />
      <div className="flex flex-wrap justify-end gap-3 text-xs text-slate-500">
        {nets.map((n) => {
          const len = value.length || fallbackLength || 0;
          return (
            <span key={n} className={len > LIMITS[n].chars ? "text-red-600" : ""}>
              {LIMITS[n].label}: {len}/{LIMITS[n].chars}
            </span>
          );
        })}
        {nets.includes("INSTAGRAM") && <span className={tags > 30 ? "text-red-600" : ""}># {tags}/30</span>}
        {nets.length === 0 && <span>{value.length} caracteres · # {tags}</span>}
      </div>
    </div>
  );
}

function Thumb({
  src,
  kind,
  isNew,
  onRemove,
  children,
}: {
  src: string;
  kind: "IMAGE" | "VIDEO";
  isNew?: boolean;
  onRemove: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="relative">
      {children}
      {kind === "VIDEO" ? (
        <video src={src} muted className={`h-20 w-20 rounded-lg bg-black object-cover ${isNew ? "ring-2 ring-indigo-200" : ""}`} />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className={`h-20 w-20 rounded-lg object-cover ${isNew ? "ring-2 ring-indigo-200" : ""}`} />
      )}
      {kind === "VIDEO" && <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[10px] text-white">vídeo</span>}
      <button
        type="button"
        onClick={onRemove}
        className="absolute -right-1 -top-1 h-5 w-5 rounded-full bg-slate-900 text-xs text-white"
        aria-label="Remover"
      >
        ×
      </button>
    </div>
  );
}

function Preview({
  kind,
  account,
  caption,
  media,
  firstComment,
  postKind,
  title,
  cover,
}: {
  cover?: string;
  postKind: Kind;
  title: string;
  kind: Net;
  account: Account;
  caption: string;
  media: { src: string; kind: "IMAGE" | "VIDEO" }[];
  firstComment: string;
}) {
  const ig = kind === "INSTAGRAM";
  const first = media[0];
  if (kind === "YOUTUBE") {
    const short = postKind === "SHORT";
    const cls = `w-full bg-black object-cover ${short ? "mx-auto aspect-[9/16] max-h-[420px]" : "aspect-video"}`;
    return (
      <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
        {first?.kind === "VIDEO" ? (
          <video src={first.src} poster={cover} muted controls className={cls} />
        ) : (
          <div className={`${cls} flex items-center justify-center text-xs text-slate-400`}>adicione 1 vídeo</div>
        )}
        <div className="space-y-1 p-3">
          <p className="font-semibold text-slate-900">{title || <span className="text-slate-400">(sem título)</span>}</p>
          <p className="flex items-center gap-2 text-xs text-slate-500">
            {account.name}
            <span className="rounded bg-slate-100 px-1.5 text-[11px] text-slate-600">{short ? "Short" : "Vídeo"}</span>
          </p>
          {caption && <p className="line-clamp-4 whitespace-pre-wrap break-words text-xs text-slate-700">{caption}</p>}
        </div>
        {firstComment && (
          <p className="border-t px-3 py-2 text-xs text-slate-600">
            <b>{account.name}</b> {firstComment}
          </p>
        )}
      </div>
    );
  }
  const vertical = postKind !== "POST";
  const mediaEl = first && (
    <div className="relative bg-black">
      {first.kind === "VIDEO" ? (
        <video src={first.src} poster={cover} muted controls className={`w-full object-cover ${vertical ? "mx-auto aspect-[9/16] max-h-[420px]" : ig ? "aspect-square" : "max-h-80"}`} />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={first.src} alt="" className={`w-full object-cover ${vertical ? "mx-auto aspect-[9/16] max-h-[420px]" : ig ? "aspect-square" : "max-h-80"}`} />
      )}
      {media.length > 1 && (
        <span className="absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-xs text-white">1/{media.length}</span>
      )}
    </div>
  );
  const head = (
    <div className="flex items-center gap-2 p-3">
      {account.avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={account.avatarUrl} alt="" className="h-8 w-8 rounded-full" />
      ) : (
        <div className="h-8 w-8 rounded-full bg-slate-200" />
      )}
      <span className="text-sm font-semibold text-slate-900">{account.name}</span>
      <span className="ml-auto rounded bg-slate-100 px-1.5 text-[11px] text-slate-600">
        {postKind === "STORY" ? "Story" : postKind === "REEL" ? "Reel" : ig ? (media.length > 1 ? "Carrossel" : "Feed") : "Post"}
      </span>
    </div>
  );
  const text = postKind === "STORY" ? null : (
    <p className="whitespace-pre-wrap break-words px-3 py-2 text-sm text-slate-800">
      {ig && <b>{account.name} </b>}
      {caption || <span className="text-slate-400">(sem texto)</span>}
    </p>
  );
  return (
    <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
      {head}
      {ig ? (
        <>
          {mediaEl}
          {text}
        </>
      ) : (
        <>
          {text}
          {mediaEl}
        </>
      )}
      {firstComment && (
        <p className="border-t px-3 py-2 text-xs text-slate-600">
          <b>{account.name}</b> {firstComment}
        </p>
      )}
    </div>
  );
}
