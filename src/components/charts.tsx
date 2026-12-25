"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";

export const SERIES = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
const nice = (max: number) => { if (max <= 0) return 1; const p = 10 ** Math.floor(Math.log10(max)); return [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= max)!; };
export type Unit = "count" | "money" | "percent";
const fmt = (u: Unit, currency = "USD") => (n: number, short = false) => u === "percent" ? `${Math.round(n)}%` : u === "money" ? new Intl.NumberFormat("en", { style: "currency", currency, notation: short && Math.abs(n) >= 10_000 ? "compact" : "standard", maximumFractionDigits: Math.abs(n) >= 100 ? 0 : 2 }).format(n) : new Intl.NumberFormat("en", { notation: short && n >= 10_000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(n);

type Props = { labels: string[]; series: { name: string; values: (number | null)[] }[]; kind?: "line" | "bar"; unit?: Unit; currency?: string; caption: string; height?: number };
/** One axis, a crosshair with exact values, and the same numbers as a table for anyone who can't use the picture. */
export function Chart({ labels, series, kind = "line", unit = "count", currency, caption, height = 220 }: Props) {
  const [at, setAt] = useState<number | null>(null), [table, setTable] = useState(false), svg = useRef<SVGSVGElement>(null), id = useId();
  // Drawn at its real width, so the lettering keeps its size on phones and wide screens.
  const box = useRef<HTMLElement>(null), [W, setW] = useState(720);
  useEffect(() => { const o = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width)))); o.observe(box.current!); return () => o.disconnect(); }, []);
  const H = height, L = 54, R = 12, T = 12, B = 26, f = fmt(unit, currency);
  const { top, low } = useMemo(() => { const v = series.flatMap((s) => s.values.filter((x): x is number => x != null)); const min = Math.min(0, ...v); return { top: nice(Math.max(0, ...v) || (min < 0 ? 0 : 1)) * (Math.max(0, ...v) || min >= 0 ? 1 : 0), low: min < 0 ? -nice(-min) : 0 }; }, [series]);
  const n = labels.length, span = top - low || 1, y = (v: number) => T + (1 - (v - low) / span) * (H - T - B);
  const slot = (W - L - R) / Math.max(1, n), x = (i: number) => (kind === "bar" ? L + slot * (i + 0.5) : n === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (n - 1));
  const move = (cx: number) => { const r = svg.current!.getBoundingClientRect(), px = ((cx - r.left) / r.width) * W; setAt(Math.max(0, Math.min(n - 1, kind === "bar" ? Math.floor((px - L) / slot) : Math.round(((px - L) / (W - L - R)) * (n - 1))))); };
  if (!n) return <figure ref={box} />;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((k) => low + k * span), every = Math.ceil(n / Math.max(2, Math.floor(W / 95))), bw = Math.min(24, (slot * 0.7) / series.length);
  return (
    <figure ref={box} className="min-w-0">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
        <div className="flex flex-wrap gap-x-4 gap-y-1">{series.length > 1 && series.map((s, i) => <span key={s.name} className="flex items-center gap-1.5 text-muted"><i className="h-0.5 w-4 rounded" style={{ background: SERIES[i], height: kind === "bar" ? 9 : 3, width: kind === "bar" ? 9 : 16 }} />{s.name}</span>)}</div>
        <button type="button" className="text-xs text-muted underline underline-offset-2 hover:text-ink" aria-expanded={table} onClick={() => setTable(!table)}>{table ? "Show chart" : "Show as table"}</button>
      </div>
      {table ? <div className="relative max-h-72 overflow-auto" tabIndex={0} role="group" aria-label={caption}><table className="tbl"><caption className="sr-only">{caption}</caption><thead><tr><th>Period</th>{series.map((s) => <th key={s.name} className="num">{s.name}</th>)}</tr></thead><tbody>{labels.map((l, i) => <tr key={l + i}><td>{l}</td>{series.map((s) => <td key={s.name} className="num">{s.values[i] == null ? "–" : f(s.values[i]!)}</td>)}</tr>)}</tbody></table></div> : (
        <div className="relative">
          <svg ref={svg} viewBox={`0 0 ${W} ${H}`} style={{ height: H }} className="block w-full touch-pan-y" role="img" aria-labelledby={id} tabIndex={0}
            onPointerMove={(e) => move(e.clientX)} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
            onKeyDown={(e) => { const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (d) { e.preventDefault(); setAt((a) => Math.max(0, Math.min(n - 1, (a ?? (d > 0 ? -1 : n)) + d))); } }}>
            <title id={id}>{caption}</title>
            {ticks.map((t) => <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={Math.abs(t) < 1e-9 ? "#4a5569" : "#2a313e"} /><text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="12" fill="#9aa6b8">{f(t, true)}</text></g>)}
            {labels.map((l, i) => i % every === 0 && <text key={i} x={x(i)} y={H - 7} textAnchor={kind === "line" && i === 0 ? "start" : "middle"} fontSize="12" fill="#9aa6b8">{l}</text>)}
            {kind === "bar" ? series.map((s, k) => s.values.map((v, i) => { if (!v) return null; const w = Math.max(2, bw - 2), bx = x(i) + (k - series.length / 2) * bw + 1, a = y(0), b = y(v), h = Math.abs(a - b), r = Math.min(4, w / 2, h), up = v > 0; return <path key={`${k}-${i}`} fill={SERIES[k]} opacity={at == null || at === i ? 1 : 0.55} d={up ? `M${bx} ${a}V${b + r}Q${bx} ${b} ${bx + r} ${b}H${bx + w - r}Q${bx + w} ${b} ${bx + w} ${b + r}V${a}Z` : `M${bx} ${a}V${b - r}Q${bx} ${b} ${bx + r} ${b}H${bx + w - r}Q${bx + w} ${b} ${bx + w} ${b - r}V${a}Z`} />; }))
              : series.map((s, k) => { let d = "", pen = false; s.values.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; pen = true; }); return <g key={s.name}>{series.length === 1 && n > 1 && <path d={`${d}L${x(n - 1)} ${y(0)}L${x(0)} ${y(0)}Z`} fill={SERIES[k]} opacity=".1" />}<path d={d} fill="none" stroke={SERIES[k]} strokeWidth="2" strokeLinejoin="round" />{n === 1 && s.values[0] != null && <circle cx={x(0)} cy={y(s.values[0])} r="4" fill={SERIES[k]} />}</g>; })}
            {at != null && kind === "line" && <><line x1={x(at)} x2={x(at)} y1={T} y2={H - B} stroke="#66738a" />{series.map((s, k) => s.values[at] != null && <circle key={k} cx={x(at)} cy={y(s.values[at]!)} r="4.5" fill={SERIES[k]} stroke="#1b2029" strokeWidth="2" />)}</>}
          </svg>
          {at != null && <div role="status" className="pointer-events-none absolute top-1 z-10 rounded-md border border-line bg-raised px-2.5 py-1.5 text-xs whitespace-nowrap shadow-lg" style={x(at) > W / 2 ? { right: `${100 - (x(at) / W) * 100 + 2}%` } : { left: `${(x(at) / W) * 100 + 2}%` }}><div className="text-muted">{labels[at]}</div>{series.map((s, k) => <div key={s.name} className="flex items-center gap-1.5"><i className="size-2 rounded-sm" style={{ background: SERIES[k] }} />{s.name}<b className="ml-auto pl-3">{s.values[at] == null ? "–" : f(s.values[at]!)}</b></div>)}</div>}
        </div>
      )}
    </figure>
  );
}
/** Ranked horizontal bars with the value written beside each one. */
export function Bars({ rows, unit = "count", currency, top }: { top?: number; rows: { label: string; value: number; note?: string }[]; unit?: Unit; currency?: string }) {
  const max = Math.max(1e-9, top ?? 0, ...rows.map((r) => r.value)), f = fmt(unit, currency);
  return <ul className="flex flex-col gap-2.5">{rows.map((r) => <li key={r.label} className="text-sm"><div className="flex justify-between gap-3"><span className="min-w-0 truncate" title={r.label}>{r.label}</span><span className="tabular-nums">{f(r.value)}{r.note && <span className="text-muted"> {r.note}</span>}</span></div><div className="mt-1 h-2 overflow-hidden rounded-r"><div className="h-full rounded-r" style={{ width: `${Math.max(0.5, (Math.max(0, r.value) / max) * 100)}%`, background: SERIES[0] }} /></div></li>)}</ul>;
}
