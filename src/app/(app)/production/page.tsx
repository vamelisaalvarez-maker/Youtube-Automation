import { and, desc, eq, isNull } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton, ActionForm, Dialog } from "@/components/client";
import { PipelinePage, pickItem } from "@/components/pipeline-page";
import { Upload } from "@/components/upload";
import { Check, Empty, Field, Notice, Panel, Select, Source, Tag } from "@/components/ui";
import { db, schema } from "@/db";
import { GRADES, MUSIC, planOf } from "@/lib/cinema";
import { getCredential } from "@/lib/credentials";
import { errorText } from "@/lib/errors";
import { clock, showTime } from "@/lib/format";
import { getSettings } from "@/lib/settings";
import type { Scene } from "@/lib/types";
import { searchStock, type StockHit } from "@/providers/media";
import { listAssets, type Asset } from "@/services/assets";
import { LOCKED } from "@/services/ideas";
import { isScriptApproved, latestScript } from "@/services/scripts";
import { addStockAction, attachAction, deleteAssetAction, generateImageAction, renderAction } from "../../actions";

export const metadata: Metadata = { title: "Video production" };
type Q = { item?: string; scene?: string; q?: string; provider?: string; kind?: string };
export default async function Production({ searchParams }: { searchParams: Promise<Q> }) {
  const q = await searchParams, picked = await pickItem("/production", q.item), { item, channel } = picked;
  const frame = { picked, page: "/production", title: "Video production", intro: "Give scenes your own footage, licensed stock or built-in graphics, then render. Scenes without a file get a designed card." };
  if (!item) return <PipelinePage {...frame}>{null}</PipelinePage>;
  const script = await latestScript(item.id);
  if (!script) return <PipelinePage {...frame}><Empty title="Write the script first" action={<Link className="btn btn-primary" href={`/scripts?item=${item.id}`}>Open the script</Link>} /></PipelinePage>;
  const [approved, assets, renders, pexels, openai, eleven] = await Promise.all([isScriptApproved(item.id, script), listAssets(channel.id), db.select().from(schema.renders).where(and(eq(schema.renders.itemId, item.id), isNull(schema.renders.scene))).orderBy(desc(schema.renders.createdAt)).limit(8), getCredential("PEXELS_API_KEY"), getCredential("OPENAI_API_KEY"), getCredential("ELEVENLABS_API_KEY")]), plan = planOf(item.plan), { prices } = await getSettings();
  const n = Math.max(0, Math.min(script.content.scenes.length - 1, Number(q.scene) || 0)), scene = script.content.scenes[n], portrait = item.format === "short", locked = LOCKED.includes(item.status);
  const provider = q.provider === "pexels" && pexels ? "pexels" as const : "openverse" as const, kind = provider === "pexels" && q.kind === "video" ? "video" as const : "image" as const;
  let hits: StockHit[] = [], stockError = "";
  if (q.q) try { hits = await searchStock(provider, q.q.slice(0, 200), kind, portrait); } catch (e) { stockError = errorText(e); }
  const byId = new Map(assets.map((a) => [a.id, a])), href = (i: number) => `/production?item=${item.id}&scene=${i}`, latest = renders.find((r) => r.status === "ready"), music = assets.filter((a) => a.kind === "music");
  const stale = latest && latest.scriptId !== script.id;
  return (
    <PipelinePage {...frame}>
      {!approved && <Notice tone="warn" title="The script isn't approved">You can prepare files and make drafts. A final render needs <Link className="link" href={`/scripts?item=${item.id}`}>an approved script</Link>.</Notice>}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <Panel title="Storyboard" note="Choose a scene to change its visual, voice or sound">
            <ol className="flex snap-x gap-3 overflow-x-auto pb-2">{script.content.scenes.map((s, i) => { const a = s.assetId ? byId.get(s.assetId) : undefined; return <li key={i} className="w-40 flex-none snap-start"><Link scroll={false} href={href(i)} aria-current={i === n ? "true" : undefined} className={`block overflow-hidden rounded-md border-2 ${i === n ? "border-accent" : "border-line hover:border-muted"}`}><div className="aspect-video bg-base"><Preview a={a} s={s} /></div><div className="truncate px-2 py-1.5 text-xs"><span className="text-muted">{i + 1}</span> {s.heading}</div></Link></li>; })}</ol>
          </Panel>
          <Panel title={`Scene ${n + 1}: ${scene.heading}`}>
            <div className="grid gap-6 md:grid-cols-2">
              <div className="flex flex-col gap-3 text-sm"><p className="text-[1rem]">{scene.narration}</p>{scene.footage && <p><b className="font-medium">Suggested footage:</b> <span className="text-muted">{scene.footage}</span></p>}{scene.sfx && <p><b className="font-medium">Sound:</b> <span className="text-muted">{scene.sfx}</span></p>}{scene.editing && <p><b className="font-medium">Editing:</b> <span className="text-muted">{scene.editing}</span></p>}</div>
              <fieldset disabled={locked} className="flex flex-col gap-4">
                <Slot label="Visual" none="Designed card" item={item.id} scene={n} slot="assetId" value={scene.assetId} options={assets.filter((a) => a.kind === "image" || a.kind === "video")} accept="image/*,video/*" />
                <Slot label="Narration" none={channel.brand.voiceProvider === "elevenlabs" ? "ElevenLabs voice" : "Local voice (robotic)"} item={item.id} scene={n} slot="voiceAssetId" value={scene.voiceAssetId} options={assets.filter((a) => a.kind === "voice")} accept="audio/*" audio="voice" />
                <Slot label="Sound effect" none="None" item={item.id} scene={n} slot="sfxAssetId" value={scene.sfxAssetId} options={assets.filter((a) => a.kind === "sfx")} accept="audio/*" audio="sfx" />
              </fieldset>
            </div>
            {!locked && <div className="mt-6 grid gap-6 border-t border-line pt-5 md:grid-cols-2">
              <div><h3 className="mb-2">Find stock for this scene</h3><form className="flex flex-col gap-2"><input type="hidden" name="item" value={item.id} /><input type="hidden" name="scene" value={n} /><input name="q" defaultValue={q.q ?? scene.footage.split(/[.,;]/)[0].slice(0, 60)} aria-label="Search words" required className="input" /><div className="flex gap-2"><Select name="provider" label="Library" value={provider} options={pexels ? { pexels: "Pexels", openverse: "Openverse" } : { openverse: "Openverse" }} />{pexels && <Select name="kind" label="Type" value={kind} options={{ image: "Photos", video: "Video" }} />}<button className="btn">Search</button></div><p className="text-xs text-muted">Only licences that allow commercial use and changes. Credits are recorded for you.{!pexels && " Add a free Pexels key for video clips."}</p></form></div>
              <div><h3 className="mb-2">Make an AI image</h3>{openai ? <ActionForm action={generateImageAction} className="flex flex-col gap-2" confirm={`This is a paid request to OpenAI, about $${prices.image.toFixed(2)}. Continue?`}><input type="hidden" name="itemId" value={item.id} /><input type="hidden" name="scene" value={n} /><input type="hidden" name="portrait" value={String(portrait)} /><textarea name="prompt" aria-label="Prompt" defaultValue={scene.visualPrompt} required className="input" /><Check name="realistic" label="Could be mistaken for a real person, place or event" hint="Then the video needs YouTube's AI disclosure" /><Check name="take" label="Make another take" hint="Without this, the same prompt is never paid for twice" /><button className="btn self-start">Make image</button></ActionForm> : <p className="text-sm text-muted">Unavailable. <Link href="/settings#integrations" className="link">Add an OpenAI key</Link>, or make the image elsewhere and upload it.</p>}</div>
            </div>}
            {stockError && <p role="alert" className="mt-4 text-sm text-bad">{stockError}</p>}
            {q.q && !stockError && (hits.length ? <ul className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">{hits.map((h) => <li key={h.id} className="min-w-0 text-xs">
              { }
              <img src={h.preview} alt={h.title} loading="lazy" className="aspect-video w-full rounded object-cover" /><div className="mt-1 truncate" title={h.title}>{h.title}</div><a className="link text-muted" href={h.sourceUrl} target="_blank" rel="noreferrer">{h.license}</a><div className="mt-1.5"><ActionButton action={addStockAction} fields={{ itemId: item.id, scene: String(n), provider, q: q.q!, kind, portrait: String(portrait), id: h.id }}>Use in scene</ActionButton></div></li>)}</ul> : <p className="mt-4 text-sm text-muted">Nothing found. Try a simpler word.</p>)}
          </Panel>
          <Panel title="Media library" note={`${assets.length} file${assets.length === 1 ? "" : "s"} in this channel`} actions={<Dialog title="Upload a file" label="Upload"><Upload itemId={item.id} /></Dialog>}>
            {assets.length ? <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">{assets.slice(0, 60).map((a) => <li key={a.id} className="min-w-0 text-xs"><div className="aspect-video overflow-hidden rounded bg-base"><Preview a={a} /></div><div className="mt-1 truncate font-medium" title={a.name}>{a.name}</div><div className="truncate text-muted" title={`${a.source}. ${a.license}`}>{a.license}</div><div className="mt-0.5 flex flex-wrap items-center gap-1">{a.aiGenerated && <Tag>AI</Tag>}{a.simulated && <Source p="simulated" />}{a.realisticAi && <Tag tone="warn">Realistic AI</Tag>}<ActionButton action={deleteAssetAction} fields={{ id: a.id }} className="text-muted underline hover:text-bad" confirm={`Delete "${a.name}"?`}>Delete</ActionButton></div></li>)}</ul> : <p className="text-sm text-muted">Empty. Files you upload or add from stock are kept here with their licence.</p>}
          </Panel>
        </div>
        <div className="flex flex-col gap-6 xl:sticky xl:top-20">
          {!locked && <Panel title="Render"><ActionForm action={renderAction} className="flex flex-col gap-3"><input type="hidden" name="itemId" value={item.id} /><div className="grid grid-cols-2 gap-3"><Field label="Shape"><Select name="aspect" value={portrait ? "9:16" : "16:9"} options={{ "16:9": "16:9 video", "9:16": "9:16 Short", "1:1": "1:1 square", "4:5": "4:5 feed" }} /></Field><Field label="Quality"><Select name="quality" value={approved ? "final" : "draft"} options={approved ? { final: `Final, ${plan.resolution === "2160p" ? "4K" : "1080p"}`, draft: "Quick draft" } : { draft: "Quick draft" }} /></Field></div>
            <Field label="Background music"><select name="music" defaultValue={plan.music} className="input">{Object.entries(MUSIC).map(([k, v]) => <option key={k} value={k}>{v}{k !== "none" && " (built in)"}</option>)}{music.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
            <div><Check name="burnCaptions" on label="Captions in the picture" /><Check name="introOutro" on={!portrait} label="Intro and outro" /></div>
            {channel.brand.voiceProvider === "elevenlabs" && !eleven && <p className="text-sm text-bad">Your channel uses ElevenLabs, but no key is saved. Add it in Settings or switch voices.</p>}
            {channel.brand.voiceProvider === "local" && <p className="text-xs text-muted">The local voice sounds robotic and is meant for drafts. For publishing, connect ElevenLabs or upload your own narration.</p>}
            <p className="text-xs text-muted">{GRADES[plan.grade][0]} look, {plan.fps} frames a second, {plan.codec === "h265" ? "H.265" : "H.264"}. <Link className="link" href={`/studio?item=${item.id}&view=sound`}>Change</Link></p><button className="btn btn-primary">Render video</button></ActionForm></Panel>}
          <Panel title="Latest version">
            {latest ? <><video controls preload="metadata" className="max-h-[32rem] w-full rounded bg-black" src={`/api/media/render/${latest.id}`} key={latest.id} /><p className="mt-2 text-sm text-muted">{latest.aspect}, {latest.quality}, {clock(latest.durationSec ?? 0)}, {showTime(latest.createdAt)}</p>{stale && <p className="mt-1 text-sm text-warn">The script changed after this render.</p>}<div className="mt-3 flex flex-wrap gap-2"><a className="btn" href={`/api/media/render/${latest.id}?download`}>Download</a>{latest.qc && <Link className="btn" href={`/studio?item=${item.id}&view=quality`}>{{ pass: "Quality: no problems", review: "Quality: have a look", fail: "Quality: problems" }[latest.qc.verdict]}</Link>}{latest.quality === "final" && <Link className="btn btn-primary" href={`/thumbnails?item=${item.id}`}>Make the thumbnail</Link>}</div></> : <p className="text-sm text-muted">Nothing rendered yet. A one-minute video usually takes a minute or two.</p>}
            {renders.length > 1 && <details className="mt-4 text-sm"><summary className="text-muted">Earlier renders</summary><ul className="mt-2 divide-y divide-line">{renders.filter((r) => r !== latest).map((r) => <li key={r.id} className="py-1.5">{r.aspect} {r.quality}, {showTime(r.createdAt)} {r.status === "ready" ? <a className="link" href={`/api/media/render/${r.id}`}>Watch</a> : <span className={r.status === "failed" ? "text-bad" : "text-info"}>{r.status === "failed" ? r.error ?? "Failed" : "Rendering"}</span>}</li>)}</ul></details>}
          </Panel>
        </div>
      </div>
    </PipelinePage>
  );
}
function Preview({ a, s }: { a?: Asset; s?: Scene }) {
  if (!a) return <div className="grid size-full place-items-center p-2 text-center text-xs text-muted">{s?.onScreenText[0] || s?.heading || "Card"}</div>;
  const src = `/api/media/asset/${a.id}`;
   
  if (a.kind === "image") return <img src={src} alt={a.name} loading="lazy" className="size-full object-cover" />;
  if (a.kind === "video") return <video src={`${src}#t=0.5`} preload="metadata" muted className="size-full object-cover" />;
  return <div className="grid size-full place-items-center p-1"><audio src={src} controls preload="none" className="w-full" /></div>;
}
function Slot({ label, none, item, scene, slot, value, options, accept, audio }: { label: string; none: string; item: string; scene: number; slot: "assetId" | "voiceAssetId" | "sfxAssetId"; value?: string | null; options: Asset[]; accept: string; audio?: "voice" | "sfx" }) {
  return <div className="flex items-end gap-2"><ActionForm action={attachAction} key={`${scene}${slot}`} className="flex min-w-0 flex-1 flex-wrap items-end gap-2"><input type="hidden" name="itemId" value={item} /><input type="hidden" name="scene" value={scene} /><input type="hidden" name="slot" value={slot} /><Field label={label} className="min-w-0 flex-1"><select key={value} name="assetId" defaultValue={value ?? ""} className="input"><option value="">{none}</option>{options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field><button className="btn">Use</button></ActionForm><Dialog title={`Upload: ${label.toLowerCase()}`} label="Upload"><Upload itemId={item} scene={scene} slot={slot} accept={accept} audioKind={audio} /></Dialog></div>;
}
