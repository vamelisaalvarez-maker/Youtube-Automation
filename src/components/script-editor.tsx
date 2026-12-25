"use client";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { saveScriptAction } from "@/app/actions";
import { TRANSITIONS, VISUALS, type Scene, type ScriptContent } from "@/lib/types";
import { ActionForm } from "./client";
import { Field, Panel } from "./ui";

const VISUAL_NAMES: Record<(typeof VISUALS)[number], string> = { title: "Title card", bullets: "Bullet points", stat: "Big number", quote: "Quote", steps: "Steps", comparison: "Comparison", footage: "Footage" };
const BLANK: Scene = { heading: "New scene", section: "main", narration: "", onScreenText: [], visual: "bullets", footage: "", visualPrompt: "", sfx: "", editing: "", transition: "cut" };
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export function ScriptEditor({ itemId, style, initial, speed, short, locked, target }: { itemId: string; style: string; initial: ScriptContent; speed: number; short: boolean; locked: boolean; target: number }) {
  const [c, setC] = useState(initial), [dirty, setDirty] = useState(false);
  const patch = (p: Partial<ScriptContent>) => { setC((x) => ({ ...x, ...p })); setDirty(true); };
  const scene = (i: number, p: Partial<Scene>) => patch({ scenes: c.scenes.map((s, k) => (k === i ? { ...s, ...p } : s)) });
  const move = (i: number, d: number) => { const s = [...c.scenes]; [s[i], s[i + d]] = [s[i + d], s[i]]; patch({ scenes: s }); };
  const secs = c.scenes.map((s) => ((s.narration.match(/\S+/g)?.length ?? 0) / 150 / speed) * 60 + 0.8), total = secs.reduce((a, b) => a + b, 0);
  const starts = secs.map((_, i) => secs.slice(0, i).reduce((a, b) => a + b, 0));
  const area = (label: string, v: string, on: (s: string) => void, hint?: string) => <Field label={label} hint={hint}><textarea className="input" value={v} onChange={(e) => on(e.target.value)} /></Field>;
  return (
    <div>
      <fieldset disabled={locked} className="contents">
      <ol className="flex flex-col gap-4">
        {c.scenes.map((s, i) => (
          <li key={i} className="panel overflow-hidden">
            <div className="flex items-center gap-2 border-b border-line bg-raised/50 px-3 py-2">
              <span className="w-12 flex-none text-sm text-muted tabular-nums" title="Estimated start">{mmss(starts[i])}</span>
              <input aria-label={`Heading of scene ${i + 1}`} value={s.heading} onChange={(e) => scene(i, { heading: e.target.value })} className="input !border-transparent !bg-transparent font-semibold" />
              <button type="button" className="btn btn-quiet !min-h-8 !px-1.5" aria-label="Move up" disabled={!i} onClick={() => move(i, -1)}><ArrowUp className="size-4" /></button>
              <button type="button" className="btn btn-quiet !min-h-8 !px-1.5" aria-label="Move down" disabled={i === c.scenes.length - 1} onClick={() => move(i, 1)}><ArrowDown className="size-4" /></button>
              <button type="button" className="btn btn-quiet !min-h-8 !px-1.5" aria-label="Delete scene" disabled={c.scenes.length < 2} onClick={() => patch({ scenes: c.scenes.filter((_, k) => k !== i) })}><Trash2 className="size-4" /></button>
            </div>
            <div className="grid gap-4 p-4 md:grid-cols-[1.5fr_1fr]">
              <Field label="Narration"><textarea className="input !min-h-36 !text-[1rem]" value={s.narration} onChange={(e) => scene(i, { narration: e.target.value })} /></Field>
              <div className="flex flex-col gap-3">
                <Field label="On-screen text" hint="One line each"><textarea className="input" value={s.onScreenText.join("\n")} onChange={(e) => scene(i, { onScreenText: e.target.value.split("\n") })} /></Field>
                <div className="grid grid-cols-2 gap-3"><Field label="Visual"><select className="input" value={s.visual} onChange={(e) => scene(i, { visual: e.target.value as Scene["visual"] })}>{VISUALS.map((v) => <option key={v} value={v}>{VISUAL_NAMES[v]}</option>)}</select></Field>
                  <Field label="Transition in"><select className="input" value={s.transition} onChange={(e) => scene(i, { transition: e.target.value as Scene["transition"] })}>{TRANSITIONS.map((v) => <option key={v} value={v}>{v[0].toUpperCase() + v.slice(1)}</option>)}</select></Field></div>
              </div>
              <details className="md:col-span-2"><summary className="text-sm text-muted">Footage, visual prompt, sound and editing notes</summary><div className="mt-3 grid gap-3 sm:grid-cols-2">{area("Recommended footage", s.footage, (v) => scene(i, { footage: v }))}{area("AI visual prompt", s.visualPrompt, (v) => scene(i, { visualPrompt: v }))}{area("Sound effects", s.sfx, (v) => scene(i, { sfx: v }))}{area("Editing instructions", s.editing, (v) => scene(i, { editing: v }))}</div></details>
            </div>
          </li>
        ))}
      </ol>
      <button type="button" className="btn mt-4" onClick={() => patch({ scenes: [...c.scenes, { ...BLANK }] })}><Plus className="size-4" />Add scene</button>
      <Panel title="Around the script" className="mt-6"><div className="grid gap-4 sm:grid-cols-2">
        {area("Opening hook", c.hook, (v) => patch({ hook: v }))}{area("What only you can say", c.originalInsight, (v) => patch({ originalInsight: v }), "Your experience, test or example. Repetitive videos without this risk losing monetization.")}
        {area("Engagement prompt", c.engagementPrompt, (v) => patch({ engagementPrompt: v }))}{area("Call to action", c.cta, (v) => patch({ cta: v }))}
        {area("Background music", c.music, (v) => patch({ music: v }))}
        <Field label="Sources" hint="One on each line: title, then a space and the link. They are added to the description."><textarea className="input" defaultValue={c.sources.map((s) => `${s.title} ${s.url}`).join("\n")} onChange={(e) => patch({ sources: e.target.value.split("\n").flatMap((l) => { const m = l.trim().match(/^(.*?)\s*(https?:\/\/\S+)$/); return m ? [{ title: m[1] || m[2].split("/")[2] || m[2], url: m[2] }] : []; }) })} /></Field>
      </div></Panel>
      </fieldset>
      {!locked && <ActionForm action={saveScriptAction} toast onDone={() => setDirty(false)} className="glass sticky bottom-0 z-20 mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-line px-4 py-3">
        <input type="hidden" name="itemId" value={itemId} /><input type="hidden" name="content" value={JSON.stringify({ ...c, scenes: c.scenes.map((s) => ({ ...s, onScreenText: s.onScreenText.map((t) => t.trim()).filter(Boolean) })) })} />
        <span className="text-sm">About <b>{mmss(total)}</b> <span className="text-muted">of a planned {mmss(target)}</span>{short && total > 60 && <span className="text-warn"> (long for a Short)</span>}</span>
        <input type="hidden" name="style" value={style} /><button className="btn btn-primary ml-auto" disabled={!dirty}>Save script</button>
      </ActionForm>}
    </div>
  );
}
