"use client";

import { startTransition, useActionState, useMemo, useState } from "react";
import type { PostFormState } from "./actions";

type Account = { id: string; name: string; network: "FACEBOOK" | "INSTAGRAM"; avatarUrl: string | null };
type ExistingMedia = { id: string; src: string };

type Props = {
  action: (state: PostFormState, form: FormData) => Promise<PostFormState>;
  accounts: Account[];
  initial?: { caption: string; accountIds: string[]; scheduledAt: string; media: ExistingMedia[] };
};

const IG_LIMIT = 2200;

export function Composer({ action, accounts, initial }: Props) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const [caption, setCaption] = useState(initial?.caption ?? "");
  const [selected, setSelected] = useState<string[]>(initial?.accountIds ?? []);
  const [kept, setKept] = useState<ExistingMedia[]>(initial?.media ?? []);
  const [files, setFiles] = useState<File[]>([]);
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  const images = [...kept.map((m) => m.src), ...previews];

  const chosen = accounts.filter((a) => selected.includes(a.id));
  const hasIg = chosen.some((a) => a.network === "INSTAGRAM");
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    // onSubmit (em vez de action) para o React não limpar o formulário quando há erro.
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        const data = new FormData(e.currentTarget, submitter);
        startTransition(() => formAction(data));
      }}
      className="grid gap-6 lg:grid-cols-[1fr_340px]"
    >
      <div className="space-y-5 rounded-xl border bg-white p-4">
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
                    on ? "border-indigo-600 bg-indigo-50 text-indigo-800" : "border-slate-300 text-slate-700"
                  }`}
                >
                  <input type="checkbox" name="accounts" value={a.id} checked={on} onChange={() => toggle(a.id)} className="sr-only" />
                  {a.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={a.avatarUrl} alt="" className="h-5 w-5 rounded-full" />
                  ) : null}
                  <span>{a.network === "INSTAGRAM" ? `@${a.name}` : a.name}</span>
                  <span className="text-xs opacity-60">{a.network === "INSTAGRAM" ? "IG" : "FB"}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <label className="block space-y-1">
          <span className="text-sm font-medium text-slate-900">Texto</span>
          <textarea
            name="caption"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            rows={7}
            placeholder="Escreva a legenda do post..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
          <span className={`block text-right text-xs ${hasIg && caption.length > IG_LIMIT ? "text-red-600" : "text-slate-500"}`}>
            {caption.length}
            {hasIg ? ` / ${IG_LIMIT}` : ""}
          </span>
        </label>

        <div className="space-y-2">
          <span className="text-sm font-medium text-slate-900">Imagens</span>
          <div className="flex flex-wrap gap-2">
            {kept.map((m) => (
              <div key={m.id} className="relative">
                <input type="hidden" name="keepMedia" value={m.id} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={m.src} alt="" className="h-20 w-20 rounded-lg object-cover" />
                <button
                  type="button"
                  onClick={() => setKept((k) => k.filter((x) => x.id !== m.id))}
                  className="absolute -right-1 -top-1 h-5 w-5 rounded-full bg-slate-900 text-xs text-white"
                  aria-label="Remover imagem"
                >
                  ×
                </button>
              </div>
            ))}
            {previews.map((src) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={src} src={src} alt="" className="h-20 w-20 rounded-lg object-cover ring-2 ring-indigo-200" />
            ))}
          </div>
          <input
            type="file"
            name="images"
            accept="image/jpeg,image/png,image/webp"
            multiple
            onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
            className="block text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm"
          />
          <p className="text-xs text-slate-500">JPG, PNG ou WEBP, até 8 MB cada, no máximo 10. Com mais de uma imagem, vira carrossel.</p>
        </div>

        <label className="block space-y-1">
          <span className="text-sm font-medium text-slate-900">Data e horário (horário de Brasília)</span>
          <input
            type="datetime-local"
            name="scheduledAt"
            defaultValue={initial?.scheduledAt}
            className="rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
          />
        </label>

        {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}

        <div className="flex flex-wrap gap-2">
          <button name="intent" value="schedule" disabled={pending} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60">
            Agendar
          </button>
          <button name="intent" value="now" disabled={pending} className="rounded-lg border border-indigo-600 px-4 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-60">
            Publicar agora
          </button>
          <button name="intent" value="draft" disabled={pending} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60">
            Salvar rascunho
          </button>
          {pending && <span className="self-center text-sm text-slate-500">Salvando...</span>}
        </div>
      </div>

      <aside className="space-y-4">
        <h3 className="text-sm font-medium text-slate-900">Prévia</h3>
        {chosen.length === 0 && <p className="text-sm text-slate-500">Escolha uma conta para ver a prévia.</p>}
        {chosen.some((a) => a.network === "INSTAGRAM") && (
          <Preview kind="INSTAGRAM" account={chosen.find((a) => a.network === "INSTAGRAM")!} caption={caption} images={images} />
        )}
        {chosen.some((a) => a.network === "FACEBOOK") && (
          <Preview kind="FACEBOOK" account={chosen.find((a) => a.network === "FACEBOOK")!} caption={caption} images={images} />
        )}
      </aside>
    </form>
  );
}

function Preview({ kind, account, caption, images }: { kind: "FACEBOOK" | "INSTAGRAM"; account: Account; caption: string; images: string[] }) {
  const ig = kind === "INSTAGRAM";
  const head = (
    <div className="flex items-center gap-2 p-3">
      {account.avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={account.avatarUrl} alt="" className="h-8 w-8 rounded-full" />
      ) : (
        <div className="h-8 w-8 rounded-full bg-slate-200" />
      )}
      <span className="text-sm font-semibold text-slate-900">{account.name}</span>
      <span className="ml-auto text-xs text-slate-400">{ig ? "Instagram" : "Facebook"}</span>
    </div>
  );
  const media = images.length > 0 && (
    <div className="relative">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={images[0]} alt="" className={`w-full object-cover ${ig ? "aspect-square" : "max-h-80"}`} />
      {images.length > 1 && (
        <span className="absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-xs text-white">1/{images.length}</span>
      )}
    </div>
  );
  const text = <p className="whitespace-pre-wrap px-3 py-2 text-sm text-slate-800">{ig ? <><b>{account.name}</b> {caption}</> : caption}</p>;
  return (
    <div className="overflow-hidden rounded-xl border bg-white">
      {head}
      {ig ? <>{media}{text}</> : <>{text}{media}</>}
      {ig && images.length === 0 && <p className="px-3 pb-3 text-xs text-red-600">O Instagram precisa de pelo menos uma imagem.</p>}
    </div>
  );
}
