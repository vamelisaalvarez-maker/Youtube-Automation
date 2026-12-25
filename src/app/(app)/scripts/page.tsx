import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton, ActionForm } from "@/components/client";
import { PipelinePage, pickItem } from "@/components/pipeline-page";
import { ScriptEditor } from "@/components/script-editor";
import { Empty, Field, Panel, Select, Source, Tag } from "@/components/ui";
import { showTime } from "@/lib/format";
import { LOCKED } from "@/services/ideas";
import { STYLES, isScriptApproved, latestScript, scriptProblems } from "@/services/scripts";
import { approveScriptAction, decideIdeaAction, factCheckAction, generateScriptAction, resolveClaimAction } from "../../actions";

export const metadata: Metadata = { title: "AI scriptwriter" };
const VERDICT = { supported: ["Supported", "ok"], unsupported: ["Not supported", "bad"], needs_source: ["Needs a source", "warn"], opinion: ["Opinion", ""] } as const;
export default async function Scripts({ searchParams }: { searchParams: Promise<{ item?: string }> }) {
  const picked = await pickItem("/scripts", (await searchParams).item), { item } = picked;
  if (!item) return <PipelinePage picked={picked} page="/scripts" title="AI scriptwriter" intro="From an approved idea to a checked script.">{null}</PipelinePage>;
  const script = await latestScript(item.id), approved = await isScriptApproved(item.id, script), problems = script ? scriptProblems(script) : [], locked = LOCKED.includes(item.status), id = { itemId: item.id };
  return (
    <PipelinePage picked={picked} page="/scripts" title="AI scriptwriter" intro="Draft it, make it yours, check the facts, then approve. Your own examples are what set the video apart.">
      {item.status === "idea" ? <Empty title="Approve this idea first" action={<ActionButton action={decideIdeaAction} fields={{ ...id, approve: "true" }} className="btn btn-primary">Approve idea</ActionButton>}>Then the script can be written.</Empty> : (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0 xl:order-none">
            {script ? <ScriptEditor key={script.id + script.version} itemId={item.id} style={script.style} initial={script.content} speed={picked.channel.brand.voiceSpeed} short={item.format === "short"} locked={locked} target={item.brief.durationMinutes * 60} /> : <Empty title="No script yet">Choose a style and generate a first draft. It covers narration, on-screen text, footage, visual prompts, music, sound effects and edits for each scene.</Empty>}
          </div>
          <div className="flex flex-col gap-6 xl:sticky xl:top-20">
            {!locked && <Panel title={script ? "Write a new version" : "Write the first draft"}><ActionForm action={generateScriptAction} className="flex flex-col gap-3" confirm={script ? "This writes a new version. The current one is kept in the history but no longer used. Continue?" : undefined}><input type="hidden" name="itemId" value={item.id} /><Field label="Style"><Select name="style" options={STYLES} value={script?.style} /></Field><Field label="Your notes" hint="Facts, experiences or examples only you have"><textarea name="instructions" maxLength={3000} className="input" /></Field><button className={script ? "btn" : "btn btn-primary"}>Generate</button></ActionForm></Panel>}
            {script && <Panel title="Fact check" note={script.factCheck && !script.content.needsFactCheck ? <><Source p={script.factCheck.provenance} /> {showTime(new Date(script.factCheck.checkedAt))}</> : "Not done for this version"}>
              {!locked && <ActionButton action={factCheckAction} fields={id} className={script.content.needsFactCheck || !script.factCheck ? "btn btn-primary" : "btn"}>Check the facts</ActionButton>}
              {script.factCheck && !script.content.needsFactCheck && <ul className="mt-4 flex max-h-[32rem] flex-col gap-4 overflow-y-auto">{script.factCheck.claims.map((c, i) => <li key={i} className="text-sm"><div className="mb-1 flex items-center gap-2"><Tag tone={VERDICT[c.verdict][1]}>{VERDICT[c.verdict][0]}</Tag>{c.resolved && <span className="text-xs text-live">Settled</span>}</div><p>{c.claim}</p>{c.note && <p className="mt-0.5 text-muted">{c.note}</p>}{c.sourceUrl && <a className="link break-all" href={c.sourceUrl} target="_blank" rel="noreferrer">{c.sourceUrl}</a>}
                {!c.resolved && !locked && <ActionForm action={resolveClaimAction} className="mt-2 flex flex-wrap gap-2"><input type="hidden" name="itemId" value={item.id} /><input type="hidden" name="index" value={i} /><input name="sourceUrl" type="url" placeholder="Source link, if you have one" aria-label="Source link" className="input min-w-0 flex-1" /><button className="btn">I checked this</button></ActionForm>}</li>)}{!script.factCheck.claims.length && <li className="text-sm text-muted">No factual claims found.</li>}</ul>}
            </Panel>}
            {script && <Panel title="Approval">{approved ? <><p className="text-sm text-live">This version is approved. Changing the words needs a new approval.</p><Link className="btn btn-primary mt-3" href={`/production?item=${item.id}`}>Make the video</Link></> : <>{problems.length > 0 && <ul className="mb-3 list-disc pl-5 text-sm marker:text-warn">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}<ActionButton action={approveScriptAction} fields={id} className="btn btn-primary" disabled={problems.length > 0}>Approve script</ActionButton></>}</Panel>}
          </div>
        </div>
      )}
    </PipelinePage>
  );
}
