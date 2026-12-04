"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { reschedulePost } from "../actions";

// Cartão de post que pode ser arrastado para outro horário/dia.
export function DraggablePost({
  postId,
  minutes,
  draggable,
  href,
  className,
  children,
}: {
  postId: string;
  minutes: string; // "HH:MM" atual, mantido ao soltar no mês
  draggable: boolean;
  href: string;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      scroll={false}
      draggable={draggable}
      onClick={(e) => e.stopPropagation()}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/socialhub-post", JSON.stringify({ postId, minutes }));
        e.dataTransfer.effectAllowed = "move";
      }}
      className={`${className} ${draggable ? "cursor-grab active:cursor-grabbing" : ""}`}
    >
      {children}
    </Link>
  );
}

// Célula do calendário: recebe posts arrastados e, se clicada vazia, abre a criação.
export function DropCell({
  brandId,
  date,
  hour,
  createHref,
  className,
  children,
}: {
  brandId: string;
  date: string; // YYYY-MM-DD
  hour?: number; // ausente = célula de dia (visão mês)
  createHref?: string;
  className: string;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const [over, setOver] = useState(false);
  const [pending, start] = useTransition();
  return (
    <div
      role={createHref ? "button" : undefined}
      onClick={() => createHref && router.push(createHref, { scroll: false })}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("text/socialhub-post")) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const raw = e.dataTransfer.getData("text/socialhub-post");
        if (!raw) return;
        const { postId, minutes } = JSON.parse(raw) as { postId: string; minutes: string };
        const [hh, mm] = minutes.split(":");
        const time = hour === undefined ? `${hh}:${mm}` : `${String(hour).padStart(2, "0")}:${mm}`;
        start(async () => {
          const res = await reschedulePost(brandId, postId, `${date}T${time}`);
          if (res?.error) alert(res.error);
          router.refresh();
        });
      }}
      className={`${className} ${over ? "bg-indigo-100/70" : ""} ${pending ? "opacity-60" : ""} ${createHref ? "cursor-pointer" : ""}`}
    >
      {children}
    </div>
  );
}

// Rola a grade de horas para perto do horário comercial ao abrir.
export function ScrollToHour({ hour }: { hour: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current?.parentElement;
    if (el) el.scrollTop = hour * 48;
  }, [hour]);
  return <div ref={ref} className="hidden" />;
}

// Link dentro de uma célula clicável, sem disparar a criação de post.
export function StopLink(props: React.ComponentProps<typeof Link>) {
  return <Link {...props} onClick={(e) => e.stopPropagation()} />;
}
