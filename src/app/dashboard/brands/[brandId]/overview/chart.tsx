"use client";

import { useEffect, useRef, useState } from "react";

export type ChartSeries = { name: string; color: string; values: (number | null)[] };

const H = 180;
const PAD = { top: 12, right: 8, bottom: 24, left: 44 };

const fmt = (n: number) => n.toLocaleString("pt-BR");
const short = (n: number) =>
  Math.abs(n) >= 1_000_000 ? `${(n / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`
  : Math.abs(n) >= 10_000 ? `${Math.round(n / 1000)} mil`
  : Math.abs(n) >= 1000 ? `${(n / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`
  : fmt(n);

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

// Gráfico diário (linhas ou barras empilhadas) com linha-guia e caixa de valores ao passar o mouse.
export function DailyChart({
  days,
  series,
  kind = "line",
  zeroBased = true,
}: {
  days: string[]; // "2026-11-01"
  series: ChartSeries[];
  kind?: "line" | "bar";
  zeroBased?: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  // Desenha na largura real do cartão, para o texto ficar sempre do mesmo tamanho.
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(480);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const n = days.length;
  const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  if (!all.length) {
    return <div ref={box} className="flex h-[180px] items-center justify-center text-sm text-slate-400">Sem dados no período</div>;
  }
  const stackTotals = days.map((_, i) => series.reduce((a, s) => a + (s.values[i] ?? 0), 0));
  const rawMax = kind === "bar" ? Math.max(...stackTotals) : Math.max(...all);
  const rawMin = kind === "bar" || zeroBased ? 0 : Math.min(...all);
  let min = rawMin;
  let max = niceMax(rawMax);
  if (!zeroBased && kind === "line") {
    const span = Math.max(rawMax - rawMin, 1);
    min = Math.max(0, Math.floor((rawMin - span * 0.2) / niceMax(span / 4)) * niceMax(span / 4));
    max = min + niceMax((rawMax - min) * 1.05);
  }
  const iw = W - PAD.left - PAD.right;
  const ih = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (n === 1 ? iw / 2 : (i * iw) / (n - 1));
  const y = (v: number) => PAD.top + ih - ((v - min) / (max - min || 1)) * ih;
  const slot = iw / n;
  const bx = (i: number) => PAD.left + i * slot;
  // Marcas do eixo sem repetir rótulo (ex.: 0 e 1 quando o máximo é 1).
  const ticks = [0, 0.5, 1]
    .map((t) => min + (max - min) * t)
    .filter((t, i, arr) => arr.findIndex((o) => Math.round(o) === Math.round(t)) === i && (max - min >= 2 || Number.isInteger(t)));
  const labelEvery = Math.ceil(n / Math.max(2, Math.floor(W / 70)));
  const dayLabel = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

  function path(values: (number | null)[]) {
    let d = "";
    let pen = false;
    values.forEach((v, i) => {
      if (v === null) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  }

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const i = kind === "bar" ? Math.floor((px - PAD.left) / slot) : Math.round(((px - PAD.left) / iw) * (n - 1));
    setHover(i >= 0 && i < n ? i : null);
  }

  const tipLeft = hover === null ? 0 : ((kind === "bar" ? bx(hover) + slot / 2 : x(hover)) / W) * 100;

  return (
    <div ref={box} className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full touch-none select-none"
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        role="img"
      >
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="#e2e8f0" strokeWidth={1} />
            <text x={PAD.left - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="#64748b">
              {short(Math.round(t))}
            </text>
          </g>
        ))}
        {days.map((d, i) =>
          i % labelEvery === 0 ? (
            <text key={d} x={kind === "bar" ? bx(i) + slot / 2 : x(i)} y={H - 6} textAnchor="middle" fontSize={11} fill="#64748b">
              {dayLabel(d)}
            </text>
          ) : null,
        )}
        {kind === "bar"
          ? days.map((d, i) => {
              let acc = 0;
              const w = Math.max(2, Math.min(18, slot - 3));
              return (
                <g key={d}>
                  {series.map((s) => {
                    const v = s.values[i] ?? 0;
                    if (!v) return null;
                    const y0 = y(acc);
                    acc += v;
                    const y1 = y(acc);
                    return (
                      <rect
                        key={s.name}
                        x={bx(i) + (slot - w) / 2}
                        y={y1}
                        width={w}
                        height={Math.max(1, y0 - y1 - 2)}
                        rx={Math.min(3, w / 2)}
                        fill={s.color}
                      />
                    );
                  })}
                </g>
              );
            })
          : series.map((s) => (
              <g key={s.name}>
                <path d={path(s.values)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                {/* Dia sem vizinhos (ex.: primeiro registro) vira um ponto. */}
                {s.values.map((v, i) =>
                  v !== null && (s.values[i - 1] ?? null) === null && (s.values[i + 1] ?? null) === null ? (
                    <circle key={i} cx={x(i)} cy={y(v)} r={4} fill={s.color} />
                  ) : null,
                )}
              </g>
            ))}
        {hover !== null && kind === "line" && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + ih} stroke="#94a3b8" strokeWidth={1} />
            {series.map((s) =>
              s.values[hover] !== null ? (
                <circle key={s.name} cx={x(hover)} cy={y(s.values[hover]!)} r={4} fill={s.color} stroke="#fff" strokeWidth={2} />
              ) : null,
            )}
          </g>
        )}
        {hover !== null && kind === "bar" && (
          <rect x={bx(hover)} y={PAD.top} width={slot} height={ih} fill="#94a3b8" opacity={0.12} />
        )}
      </svg>
      {hover !== null && (
        <div
          className="pointer-events-none absolute top-0 z-10 min-w-32 -translate-x-1/2 rounded-lg border bg-white px-3 py-2 text-xs shadow-lg"
          style={{ left: `${Math.min(85, Math.max(15, tipLeft))}%` }}
        >
          <p className="mb-1 text-slate-500">{dayLabel(days[hover])}</p>
          {series.map((s) => (
            <p key={s.name} className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-slate-600">
                <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                {s.name}
              </span>
              <strong className="text-slate-900">{s.values[hover] === null ? "–" : fmt(s.values[hover]!)}</strong>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
