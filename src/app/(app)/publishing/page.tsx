import { and, asc, eq, inArray } from "drizzle-orm";
import { CircleAlert, CircleCheck, Info, OctagonAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton, ActionForm, LocalTime } from "@/components/client";
import { PipelinePage, pickItem } from "@/components/pipeline-page";
import { PublishForm } from "@/components/publish-form";
import { Check, Empty, Field, Notice, Panel, Scroll, Tag } from "@/components/ui";
import { db, schema } from "@/db";
import { hasRole } from "@/lib/auth";
import { showDay, showTime } from "@/lib/format";
import type { ComplianceFinding } from "@/lib/types";
import { getConnection } from "@/providers/youtube";
import { POLICIES, evaluate, latestCheck, publishApproval, verdictOf } from "@/services/compliance";
import { LOCKED } from "@/services/ideas";
import { publicationsOf, watchUrl } from "@/services/publishing";
import { approvePublishAction, checkAction, markManualAction, policyReviewed, runWorkflowAction, sendBackAction } from "../../actions";

export const metadata: Metadata = { title: "Publishing manager" };
const STATE = { queued: "Waiting to upload", uploading: "Uploading", processing: "YouTube is processing it", scheduled: "Scheduled", published: "Published", failed: "Failed", simulated: "Practice run" };
const ORDER = { block: 0, warn: 1, info: 2 };
export default async function Publishing({ searchParams }: { searchParams: Promise<{ item?: string }> }) {
  const picked = await pickItem("/publishing", (await searchParams).item), { item, channel, user } = picked, owner = hasRole(user, "owner");
  const [pubs, snaps, waiting] = await Promise.all([publicationsOf(channel.id), db.select().from(schema.policySnapshots), db.select().from(schema.items).where(and(eq(schema.items.channelId, channel.id), inArray(schema.items.status, ["awaiting_review", "approved"]))).orderBy(asc(schema.items.plannedFor))]);
  const snap = new Map(snaps.map((s) => [s.url, s]));
  return (
    <PipelinePage picked={picked} page="/publishing" title="Publishing manager" intro="Nothing leaves this app until an owner approves this exact version. Any later change needs a new approval.">
      {item && <Review {...{ item, channel, owner }} />}
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
        <Panel title="Waiting for a decision">{waiting.length ? <ul className="divide-y divide-line">{waiting.map((w) => <li key={w.id} className="flex items-center justify-between gap-3 py-2"><Link className="hover:underline" href={`/publishing?item=${w.id}`}>{w.title}</Link><span className="flex-none text-sm text-muted">{w.status === "approved" ? "Approved, not published" : "To review"}{w.plannedFor && `, planned ${showDay(w.plannedFor)}`}</span></li>)}</ul> : <p className="text-sm text-muted">No video is waiting.</p>}</Panel>
        <Panel title="Publishing history">{pubs.length ? <Scroll><table className="tbl"><thead><tr><th>Video</th><th>State</th><th>When</th></tr></thead><tbody>{pubs.map(({ p, title }) => <tr key={p.id}><td className="min-w-40">{p.ytVideoId ? <a className="link" href={watchUrl(p.ytVideoId)} target="_blank" rel="noreferrer">{title}</a> : title}{p.error && <div className="text-xs text-bad">{p.error}</div>}</td><td><Tag tone={p.state === "failed" ? "bad" : p.state === "published" ? "ok" : p.state === "simulated" ? "" : "warn"}>{STATE[p.state]}</Tag>{p.mode === "manual" && <div className="text-xs text-muted">Uploaded by hand</div>}{p.mode === "live" && p.state !== "failed" && <div className="text-xs text-muted">{p.visibility}{p.thumbnailState && `, thumbnail ${p.thumbnailState}`}{p.captionsState && `, captions ${p.captionsState}`}</div>}</td><td className="whitespace-nowrap"><LocalTime at={(p.publishAt ?? p.updatedAt).toISOString()} /></td></tr>)}</tbody></table></Scroll> : <p className="text-sm text-muted">Nothing published yet.</p>}</Panel>
        <Panel id="policies" className="scroll-mt-20 lg:col-span-2" title="YouTube's rules" note="This app notices when an official page changes. A person has to read what changed." actions={<ActionButton action={runWorkflowAction} fields={{ type: "policy.check" }}>Check for changes</ActionButton>}>
          <ul className="divide-y divide-line">{POLICIES.map((p) => { const s = snap.get(p.url), unread = s?.changedAt && !s.reviewedAt; return <li key={p.url} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5"><div className="min-w-0 flex-1 basis-72"><a className="link" href={p.url} target="_blank" rel="noreferrer">{p.title}</a><div className="text-xs text-muted">{s?.checkedAt ? `Checked ${showTime(s.checkedAt)}` : "Not checked yet"}{s?.lastError && <span className="text-bad"> Last automatic check failed: {s.lastError}</span>}</div></div>{unread && <Tag tone="warn">Changed, not read</Tag>}{s?.reviewedAt && <Tag tone="ok">Read {showDay(s.reviewedAt)}</Tag>}<ActionButton action={policyReviewed} fields={{ url: p.url }}>I have read it</ActionButton></li>; })}</ul>
        </Panel>
      </div>
    </PipelinePage>
  );
}
async function Review({ item, channel, owner }: { item: typeof schema.items.$inferSelect; channel: typeof schema.channels.$inferSelect; owner: boolean }) {
  const [{ p, findings }, check, conn] = await Promise.all([evaluate(channel.id, item.id), latestCheck(item.id), getConnection(channel.id)]);
  const approval = await publishApproval(item.id, p.hash), current = check?.packageHash === p.hash, all = [...findings, ...(current ? check!.findings.filter((f) => f.rule === "ai_review") : [])].sort((a, b) => ORDER[a.level] - ORDER[b.level]), verdict = verdictOf(all), locked = LOCKED.includes(item.status), id = { itemId: item.id };
  if (!p.render || !p.meta || !p.thumbnail) return <Empty title="Not ready for review yet" action={<><Link className="btn" href={`/production?item=${item.id}`}>Video {p.render ? "✓" : "missing"}</Link><Link className="btn" href={`/thumbnails?item=${item.id}`}>Thumbnail {p.thumbnail ? "✓" : "missing"}</Link><Link className="btn" href={`/seo?item=${item.id}`}>Details {p.meta ? "✓" : "missing"}</Link></>}>A final render, a chosen thumbnail, and a title and description are needed first.</Empty>;
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[1.1fr_1fr]">
      <Panel title="What will be published" note="Exactly this, nothing else">
        <video controls preload="metadata" poster={`/api/media/thumbnail/${p.thumbnail.id}`} className="max-h-[30rem] w-full rounded bg-black" src={`/api/media/render/${p.render.id}`} />
        <h3 className="mt-4 !text-lg">{p.title}</h3><div className="mt-2 flex flex-wrap gap-1.5">{p.disclosures.containsSyntheticMedia && <Tag tone="warn">AI content disclosed</Tag>}{p.disclosures.hasPaidPromotion && <Tag tone="warn">Paid promotion</Tag>}<Tag>{p.disclosures.madeForKids ? "Made for kids" : "Not made for kids"}</Tag>{p.meta.tags.slice(0, 8).map((t) => <Tag key={t}>{t}</Tag>)}</div>
        <pre className="mt-3 max-h-64 overflow-auto rounded bg-base p-3 font-sans text-sm break-words whitespace-pre-wrap">{p.description}</pre>
        <details className="mt-3 text-sm"><summary className="text-muted">Files used, with rights</summary><ul className="mt-2 list-disc pl-5">{p.assets.length ? p.assets.map((a) => <li key={a.id}>{a.name}: {a.license}{a.attribution && ` (${a.attribution})`}</li>) : <li>Only built-in graphics{p.render.voiceProvider && ` and the ${p.render.voiceProvider} voice`}</li>}</ul></details>
      </Panel>
      <div className="flex min-w-0 flex-col gap-6">
        <Panel title="Pre-publication checklist" note={current ? `Checked ${showTime(check!.createdAt)}` : check ? "Something changed after the last check" : "Not checked yet"} actions={!locked && <ActionButton action={checkAction} fields={id} className={current ? "btn" : "btn btn-primary"}>{current ? "Check again" : "Run the check"}</ActionButton>}>
          <ul className="flex max-h-[26rem] flex-col gap-3.5 overflow-y-auto">{all.map((f, i) => <Finding key={i} f={f} />)}</ul>
        </Panel>
        {locked ? <Panel title="Done"><p className="text-sm">This video is on YouTube or scheduled there. Change it in YouTube Studio.</p></Panel> : !approval ? (
          <section className="rounded-xl border-2 border-accent bg-surface p-5"><h2>Your approval</h2><p className="mt-1 mb-4 text-sm text-muted">Approving doesn&apos;t publish. It unlocks the options for this exact version.</p>
            {!owner ? <p className="text-sm">Only an owner can approve. They will find it under Waiting for a decision.</p> : <><ActionForm action={approvePublishAction} className="flex flex-col gap-3"><input type="hidden" name="itemId" value={item.id} /><input type="hidden" name="seenHash" value={p.hash} />{verdict === "warnings" && <Check name="acknowledged" label="I have read every point above and take responsibility for them." />}<Field label="Note, for your records"><input name="note" maxLength={500} className="input" /></Field><button className="btn btn-primary !min-h-11 !text-base" disabled={!current || verdict === "blocked"}>Approve for publishing</button>{(!current || verdict === "blocked") && <p className="text-sm text-warn">{verdict === "blocked" ? "Fix the problems marked in red first." : "Run the check on this version first."}</p>}</ActionForm>{item.status === "awaiting_review" && <ActionForm action={sendBackAction} className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4"><input type="hidden" name="itemId" value={item.id} /><input name="note" aria-label="What should change" placeholder="What should change?" maxLength={500} className="input min-w-0 flex-1" /><button className="btn">Send back</button></ActionForm>}</>}
          </section>
        ) : (
          <section className="rounded-xl border-2 border-live bg-surface p-5"><h2>Approved</h2><p className="mt-1 mb-4 text-sm text-muted">By an owner, {showTime(approval.createdAt)}. Not published yet: choose how.</p>
            {!owner ? <p className="text-sm">An owner has to start the upload.</p> : <>
              <PublishForm itemId={item.id} connected={!!conn && conn.status === "connected"} title={conn?.title} demo={channel.isDemo} video={p.title} />
              <div className="mt-5 border-t border-line pt-4"><h3>Or upload it yourself</h3><p className="mt-1 text-sm text-muted">The ZIP holds the video, thumbnail, captions, description and step-by-step instructions.</p><a className="btn mt-3" href={`/api/export/${item.id}?channel=${channel.id}`}>Download the package</a>{!channel.isDemo && <ActionForm action={markManualAction} className="mt-4 flex flex-wrap items-end gap-2"><input type="hidden" name="itemId" value={item.id} /><Field label="Then paste the YouTube link" className="min-w-0 flex-1"><input name="url" type="url" required className="input" placeholder="https://www.youtube.com/watch?v=" /></Field><button className="btn">Mark as published</button></ActionForm>}</div>
              <div className="mt-4 border-t border-line pt-4"><ActionButton action={sendBackAction} fields={id} className="btn btn-danger" confirm="Withdraw your approval?">Withdraw approval</ActionButton></div></>}
          </section>
        )}
        {conn?.status === "auth_required" && <Notice tone="warn" title="YouTube needs you to sign in again"><Link className="link" href="/settings#youtube">Reconnect in Settings</Link></Notice>}
      </div>
    </div>
  );
}
function Finding({ f }: { f: ComplianceFinding }) {
  const [Icon, tone, label] = f.level === "block" ? [OctagonAlert, "text-bad", "Must fix"] : f.level === "warn" ? [CircleAlert, "text-warn", "Review"] : [f.rule === "monetization" ? Info : CircleCheck, "text-muted", "Note"];
  return <li className="flex gap-2.5 text-sm"><Icon className={`mt-0.5 size-4.5 flex-none ${tone}`} aria-label={label} /><div><div className="font-medium">{f.title}</div><div className="text-muted">{f.why}</div>{f.fix && <div className="mt-0.5"><b className="font-medium">{f.level === "info" ? "Good to know:" : "What to do:"}</b> {f.fix}</div>}{f.policyUrl && <a className="link text-xs" href={f.policyUrl} target="_blank" rel="noreferrer">Official rule</a>}</div></li>;
}
