"use client";
import { useState } from "react";
import type { ActionState } from "@/lib/action";
import { ActionForm } from "./client";
import { Check, Field } from "./ui";

export type Generator = { value: string; label: string; ready: boolean; perSecond: number; seconds: number[]; text: boolean; image: boolean; prompt: string; output: string; rights: string; free: boolean; simulated: boolean };
const usd = (n: number) => `$${n.toFixed(n > 0 && n < 0.1 ? 3 : 2)}`;
/** Shows the price before anything is sent, and sends the price the person agreed to along with the request. */
export function ClipForm({ action, itemId, scene, want, generators, hasImage, left, approved, prefer }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; itemId: string; scene: number; want: number; generators: Generator[]; hasImage: boolean; left: number; approved: boolean; prefer: "free" | "paid" }) {
  const usable = generators.filter((g) => g.ready), [id, pick] = useState((usable.find((g) => (prefer === "paid" ? !g.free : g.free)) ?? usable[0]).value), g = generators.find((x) => x.value === id)!;
  const fits = g.seconds.find((s) => s >= want) ?? g.seconds.at(-1)!, [chosen, setSeconds] = useState<number | null>(null), seconds = chosen && g.seconds.includes(chosen) ? chosen : fits, price = g.perSecond * seconds, cheaper = usable.filter((x) => !x.simulated && x.value !== id && x.perSecond * (x.seconds.find((s) => s >= seconds) ?? x.seconds.at(-1)!) < price - 0.001 && (x.text || hasImage)).sort((a, b) => a.perSecond - b.perSecond)[0];
  return (
    <ActionForm action={action} confirm={g.free ? undefined : `This sends one paid request to ${g.label} for about ${usd(price)}. Continue?`} className="flex flex-col gap-3">
      <input type="hidden" name="itemId" value={itemId} /><input type="hidden" name="scene" value={scene} /><input type="hidden" name="agreedUsd" value={price} />
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
        <Field label="Made by"><select name="generator" className="input" value={id} onChange={(e) => { pick(e.target.value); setSeconds(null); }}>{generators.map((x) => <option key={x.value} value={x.value} disabled={!x.ready}>{x.label}{x.ready ? "" : " (no key)"}</option>)}</select></Field>
        <Field label="Seconds"><select name="seconds" className="input" value={seconds} onChange={(e) => setSeconds(Number(e.target.value))}>{g.seconds.map((s) => <option key={s}>{s}</option>)}</select></Field>
      </div>
      {!(g.free && !g.simulated) && <Field label="Prompt" hint="Written from this scene's direction. Change it if you like."><textarea name="prompt" key={id} defaultValue={g.prompt} className="input" /></Field>}
      <div>{g.image && hasImage && <Check key={`i${id}`} name="useImage" on={!g.text} label="Start from this scene's picture" hint="Keeps the look and the subject closer to what you chose" />}
        {!g.free && <Check name="realistic" on label="Could be mistaken for a real person, place or event" hint="Untick only for clearly drawn or animated styles. YouTube requires a disclosure for realistic AI." />}<Check name="newTake" label="Make another take" hint="Without this, an identical request is never paid for twice" /></div>
      <p className="text-sm">{g.simulated ? <span className="text-sim">Practice only. It is stamped SIMULATED and can&apos;t be published.</span> : g.free ? "Free. An abstract moving backdrop in your brand colours." : <><b>About {usd(price)}</b> <span className="text-muted">for {seconds} seconds at {g.output}. {usd(left)} is left for this video. {g.rights}.</span></>}</p>
      {!g.free && cheaper && <p className="text-xs text-muted">Cheaper: {cheaper.label}{cheaper.free ? ", free" : `, about ${usd(cheaper.perSecond * (cheaper.seconds.find((s) => s >= seconds) ?? cheaper.seconds.at(-1)!))}`}. Stock footage may also fit.</p>}
      {!g.free && !approved && <p className="text-xs text-warn">Approve the storyboard first. Paid clips stay locked until then.</p>}
      <button className="btn self-start">{g.free ? "Make clip" : `Make clip for about ${usd(price)}`}</button>
    </ActionForm>
  );
}
