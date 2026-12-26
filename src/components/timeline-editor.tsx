"use client";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ActionState } from "@/lib/action";
import { GRAPHICS, type Graphic, type Layer } from "@/lib/cinema";
import { clock } from "@/lib/format";
import { TRANSITIONS, type Scene } from "@/lib/types";
import { buildTimeline } from "@/services/render/timeline";
import { ActionForm } from "./client";
import { Field } from "./ui";

export type Row = { heading: string; narration: string; /** Length without a minimum time. */ natural: number; spoken: number; still: string; footage: boolean; video: boolean; sound: string; hold: number | null; trim: number | null; focus: { x: number; y: number } | null; transition: Scene["transition"]; layers: Layer[]; graphics: Graphic[] };
type Pick = { id: string; name: string; kind: string };
const TRANSITION_NAMES: Record<Scene["transition"], string> = { cut: "Cut", fade: "Fade", dissolve: "Slow dissolve", slide: "Slide", wipe: "Wipe", push: "Push", dip: "Dip to black" };
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Tracks for picture, footage on top, graphics, voice, effects and music. Everything that can be dragged can also be typed. */
export function TimelineEditor({ itemId, rows: saved, assets, music, action, video }: { itemId: string; rows: Row[]; assets: Pick[]; music: string; action: (p: ActionState, fd: FormData) => Promise<ActionState>; video: { src: string; starts: (number | null)[] } | null }) {
  const [rows, set] = useState(saved), [at, pick] = useState(0), [px, zoom] = useState(() => Math.round(Math.max(6, Math.min(60, 900 / Math.max(1, saved.reduce((n, r) => n + Math.max(r.natural, r.hold ?? 0), 0)))))), [head, setHead] = useState<number | null>(null), player = useRef<HTMLVideoElement>(null);
  const tl = useMemo(() => buildTimeline(rows.map((r) => ({ duration: Math.max(r.natural, r.hold ?? 0), transition: r.transition }))), [rows]);
  const data = JSON.stringify(rows.map(({ hold, trim, focus, transition, layers, graphics }) => ({ hold, trim, focus, transition, layers, graphics })));
  const [base, setBase] = useState(data), dirty = data !== base;
  useEffect(() => { if (!dirty) return; const f = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener("beforeunload", f); return () => removeEventListener("beforeunload", f); }, [dirty]);
  const edit = (i: number, v: Partial<Row>) => set((all) => all.map((r, k) => (k === i ? { ...r, ...v } : r)));
  const s = rows[at], len = tl.clips[at].duration, W = Math.max(320, tl.duration * px);
  const grab = (e: React.PointerEvent, apply: (dx: number) => void) => {
    e.preventDefault(); e.stopPropagation();
    const x = e.clientX, move = (ev: PointerEvent) => apply((ev.clientX - x) / px), end = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", end); removeEventListener("pointercancel", end); };
    addEventListener("pointermove", move); addEventListener("pointerup", end); addEventListener("pointercancel", end);
  };
  const choose = (i: number) => { pick(i); const t = video?.starts[i]; if (t != null && player.current) player.current.currentTime = t; };
  const layer = (i: number, v: Partial<Layer>) => edit(at, { layers: s.layers.map((l, k) => (k === i ? { ...l, ...v } : l)) }), graphic = (i: number, v: Partial<Graphic>) => edit(at, { graphics: s.graphics.map((g, k) => (k === i ? { ...g, ...v } : g)) });
  const label = (t: string) => <div className="sticky left-0 z-10 flex w-20 flex-none items-center bg-surface pr-2 text-xs text-muted">{t}</div>;
  const track = (name: string, body: (i: number) => React.ReactNode, h = "h-8") => <div className="flex">{label(name)}<div className={`relative ${h} flex-none border-b border-line`} style={{ width: W }}>{rows.map((_, i) => <div key={i} className="contents">{body(i)}</div>)}</div></div>;
  const box = (i: number, from: number, dur: number, cls: string, text: string, more?: React.ReactNode, key?: number, on?: (e: React.PointerEvent) => void) => <div key={key} onPointerDown={on} title={text} className={`absolute top-1 bottom-1 overflow-hidden rounded-sm px-1 text-[0.7rem] leading-6 whitespace-nowrap ${on ? "cursor-grab touch-none select-none" : ""} ${cls}`} style={{ left: (tl.clips[i].start + from) * px, width: Math.max(3, dur * px - 1) }}>{text}{more}</div>;
  const step = Math.max(1, [1, 2, 5, 10, 15, 30, 60, 120].find((n) => n * px >= 52) ?? 300);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      {video && <div className="flex justify-center rounded-lg bg-black"><video ref={player} controls preload="metadata" src={video.src} className="max-h-96" onTimeUpdate={(e) => { const t = e.currentTarget.currentTime, i = video.starts.findLastIndex((x) => x != null && x <= t); setHead(i < 0 ? null : Math.min(tl.clips[i].start + t - video.starts[i]!, tl.duration)); }} /></div>}
      <div className="min-w-0">
        <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm"><span>About {clock(tl.duration)} long</span><label className="flex items-center gap-2 text-muted">Zoom<input type="range" className="accent-accent" min={4} max={60} value={px} onChange={(e) => zoom(Number(e.target.value))} /></label><span className="text-muted">Lengths are estimates until the voice is recorded.</span></div>
        <div className="overflow-x-auto pb-2" role="group" aria-label="Timeline" tabIndex={0}>
          <div className="relative w-max">
            <div className="flex">{label("")}<div className="relative h-5 flex-none text-[0.7rem] text-muted" style={{ width: W }}>{Array.from({ length: Math.floor(tl.duration / step) + 1 }, (_, i) => <span key={i} className="absolute border-l border-line pl-1" style={{ left: i * step * px }}>{clock(i * step)}</span>)}</div></div>
            <div className="flex">{label("Picture")}<div className="relative h-16 flex-none border-b border-line" style={{ width: W }}>{rows.map((r, i) => <div key={i} className={`absolute top-1 bottom-1 overflow-hidden rounded border-2 bg-base ${i === at ? "z-[1] border-accent" : "border-line"}`} style={{ left: tl.clips[i].start * px, width: Math.max(8, tl.clips[i].duration * px - 1) }}>
              <button type="button" aria-pressed={i === at} aria-label={`Scene ${i + 1}: ${r.heading}`} onClick={() => choose(i)} className="absolute inset-0 bg-cover bg-center text-left" style={{ backgroundImage: `url("${r.still}")` }}><span className="absolute inset-x-0 bottom-0 truncate bg-black/75 px-1 text-[0.7rem] text-white">{i + 1} {r.heading}</span></button>
              <span aria-hidden onPointerDown={(e) => { const from = tl.clips[i].duration; pick(i); grab(e, (dx) => { const v = r1(from + dx); edit(i, { hold: v <= r.natural ? null : Math.min(120, v) }); }); }} className="absolute top-0 right-0 bottom-0 w-2 cursor-ew-resize touch-none bg-accent/70" />
            </div>)}</div></div>
            {track("On top", (i) => rows[i].layers.map((l, k) => box(i, l.at, l.duration, "bg-info/30 text-ink", assets.find((a) => a.id === l.assetId)?.name ?? "Footage", undefined, k, (e) => { pick(i); const from = l.at; grab(e, (dx) => edit(i, { layers: rows[i].layers.map((x, m) => (m === k ? { ...x, at: r1(Math.max(0, Math.min(tl.clips[i].duration - 0.5, from + dx))) } : x)) })); })))}
            {track("Graphics", (i) => rows[i].graphics.map((g, k) => box(i, g.at ?? 0.6 + k * 0.5, 3, `bg-accent/25 text-ink ${g.at == null ? "border border-dashed border-accent" : ""}`, g.text || GRAPHICS[g.kind], undefined, k, (e) => { pick(i); const from = g.at ?? 0.6 + k * 0.5; grab(e, (dx) => edit(i, { graphics: rows[i].graphics.map((x, m) => (m === k ? { ...x, at: r1(Math.max(0, Math.min(tl.clips[i].duration - 0.5, from + dx))) } : x)) })); })))}
            {track("Voice", (i) => rows[i].narration.trim() ? box(i, 0.35, rows[i].spoken, "bg-live/25 text-ink", rows[i].narration) : null)}
            {track("Effects", (i) => rows[i].sound ? box(i, 0, 1.2, "bg-warn/30 text-ink", rows[i].sound) : null)}
            <div className="flex">{label("Music")}<div className="relative h-8 flex-none" style={{ width: W }}><div className={`absolute inset-x-0 top-1 bottom-1 truncate rounded-sm px-2 text-[0.7rem] leading-6 ${music ? "bg-raised text-ink" : "text-muted"}`}>{music || "None"}</div></div></div>
            {head != null && <div aria-hidden className="pointer-events-none absolute top-0 bottom-0 z-[5] w-px bg-white" style={{ left: 80 + head * px }} />}
          </div>
        </div>
      </div>
      <fieldset className="min-w-0 border-t border-line pt-5">
        <legend className="sr-only">Scene {at + 1}</legend>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h3>Scene {at + 1}: {s.heading}</h3><div className="flex gap-2"><button type="button" className="btn" disabled={!at} onClick={() => choose(at - 1)}>Previous</button><button type="button" className="btn" disabled={at === rows.length - 1} onClick={() => choose(at + 1)}>Next</button></div></div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="At least, in seconds" hint={`The words need ${s.natural.toFixed(1)}`}><input type="number" min={0} max={120} step={0.1} className="input" value={s.hold ?? ""} onChange={(e) => edit(at, { hold: e.target.value === "" ? null : Number(e.target.value) })} /></Field>
          <Field label="How it enters"><select className="input" value={s.transition} onChange={(e) => edit(at, { transition: e.target.value as Scene["transition"] })}>{TRANSITIONS.map((t) => <option key={t} value={t}>{TRANSITION_NAMES[t]}</option>)}</select></Field>
          {s.video && <Field label="Skip the clip's first seconds"><input type="number" min={0} step={0.1} className="input" value={s.trim ?? ""} onChange={(e) => edit(at, { trim: e.target.value === "" ? null : Number(e.target.value) })} /></Field>}
          {s.footage && <Field label="Keep in view" hint="Where the subject is. In a Short this also fills the screen with a wide picture."><select className="input" value={s.focus ? `${s.focus.x},${s.focus.y}` : ""} onChange={(e) => { const [x, y] = e.target.value.split(",").map(Number); edit(at, { focus: e.target.value ? { x, y } : null }); }}><option value="">Automatic</option><option value="0.5,0.5">Centre</option><option value="0.2,0.5">Left</option><option value="0.8,0.5">Right</option><option value="0.5,0.2">Top</option><option value="0.5,0.8">Bottom</option></select></Field>}
        </div>
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6">
          <div><h3 className="mb-2">Footage on top</h3><ul className="flex flex-col gap-3">{s.layers.map((l, i) => <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[minmax(0,2fr)_5rem_5rem_7rem_auto]">
            <select aria-label={`File for layer ${i + 1}`} className="input" value={l.assetId} onChange={(e) => layer(i, { assetId: e.target.value })}>{assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
            <input aria-label={`Layer ${i + 1} starts after`} type="number" min={0} max={Math.max(0, len - 0.5)} step={0.1} className="input" value={l.at} onChange={(e) => layer(i, { at: Number(e.target.value) })} /><input aria-label={`Layer ${i + 1} lasts`} type="number" min={0.5} step={0.1} className="input" value={l.duration} onChange={(e) => layer(i, { duration: Number(e.target.value) })} />
            <select aria-label={`Layer ${i + 1} size`} className="input" value={l.mode} onChange={(e) => layer(i, { mode: e.target.value as Layer["mode"] })}><option value="full">Full frame</option><option value="inset">Corner</option></select><button type="button" className="btn btn-quiet" aria-label={`Remove layer ${i + 1}`} onClick={() => edit(at, { layers: s.layers.filter((_, k) => k !== i) })}><Trash2 className="size-4" /></button></li>)}</ul>
            {assets.length ? <button type="button" className="btn mt-2" disabled={s.layers.length >= 12} onClick={() => edit(at, { layers: [...s.layers, { assetId: assets[0].id, at: Math.min(1, r1(len / 3)), duration: Math.max(0.5, Math.min(3, r1(len / 2))), mode: "full" }] })}><Plus className="size-4" />Add footage</button> : <p className="text-sm text-muted">Add pictures or clips to the media library first.</p>}</div>
          <div><h3 className="mb-2">Graphics</h3><ul className="flex flex-col gap-3">{s.graphics.map((g, i) => <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[8.5rem_minmax(0,1fr)_minmax(0,1fr)_5rem_auto]">
            <select aria-label={`Graphic ${i + 1} type`} className="input" value={g.kind} onChange={(e) => graphic(i, { kind: e.target.value as Graphic["kind"] })}>{Object.entries(GRAPHICS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select><input aria-label={`Graphic ${i + 1} text`} maxLength={90} className="input" value={g.text} placeholder="Text" onChange={(e) => graphic(i, { text: e.target.value })} /><input aria-label={`Graphic ${i + 1} second line`} maxLength={120} disabled={g.kind !== "lower_third"} className="input disabled:opacity-40" value={g.sub} placeholder="Second line" onChange={(e) => graphic(i, { sub: e.target.value })} />
            <input aria-label={`Graphic ${i + 1} appears after`} type="number" min={0} step={0.1} className="input" value={g.at ?? ""} placeholder="Auto" onChange={(e) => graphic(i, { at: e.target.value === "" ? null : Number(e.target.value) })} /><button type="button" className="btn btn-quiet" aria-label={`Remove graphic ${i + 1}`} onClick={() => edit(at, { graphics: s.graphics.filter((_, k) => k !== i) })}><Trash2 className="size-4" /></button></li>)}</ul>
            <button type="button" className="btn mt-2" disabled={s.graphics.length >= 6} onClick={() => edit(at, { graphics: [...s.graphics, { kind: "keyword", text: s.heading.slice(0, 90), sub: "", at: null }] })}><Plus className="size-4" />Add graphic</button><p className="mt-2 text-xs text-muted">Auto shows a graphic when the narrator says its words.</p></div>
        </div>
      </fieldset>
      <ActionForm action={action} onDone={() => setBase(data)} toast className="flex flex-wrap items-center gap-3 border-t border-line pt-4"><input type="hidden" name="itemId" value={itemId} /><input type="hidden" name="timeline" value={data} /><button className="btn btn-primary" disabled={!dirty}>Save timeline</button><span className="text-sm text-muted">{dirty ? "You have unsaved changes" : "Everything is saved"}</span></ActionForm>
    </div>
  );
}
