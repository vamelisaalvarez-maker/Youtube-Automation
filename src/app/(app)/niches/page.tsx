import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton, ActionForm } from "@/components/client";
import { Check, Empty, Field, Header, Meter, Panel, Source, Tag } from "@/components/ui";
import { pageContext } from "@/lib/channel";
import { compact } from "@/lib/format";
import { getSettings } from "@/lib/settings";
import { CATEGORIES } from "@/services/niche-seeds";
import { CRITERIA, listNiches, type Criterion } from "@/services/niches";
import { decideNicheAction, discoverNiches, draftStrategyAction, saveWeights } from "../../actions";

export const metadata: Metadata = { title: "Niche research" };
const List = ({ title, items }: { title: string; items: string[] }) => items.length ? <div><h3>{title}</h3><ul className="mt-1.5 list-disc pl-5 text-sm marker:text-muted">{items.map((x) => <li key={x}>{x}</li>)}</ul></div> : null;

export default async function Niches({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { channel } = await pageContext(), [list, { weights }, { id }] = await Promise.all([listNiches(channel.id), getSettings(), searchParams]);
  const n = list.find((x) => x.id === id) ?? list[0], e = n?.evidence;
  return (
    <>
      <Header title="Niche research">Compare options on twelve criteria, see what each score rests on, and approve one. Your strategy and ideas build on the niche you approve.</Header>
      <div className="grid items-start gap-6 xl:grid-cols-[22rem_1fr]">
        <div className="flex flex-col gap-6">
          <Panel title={list.length ? "Compared" : "Start here"}>
            {list.length ? <ol className="-mx-2 flex flex-col gap-1">{list.map((x) => <li key={x.id}><Link href={`/niches?id=${x.id}`} scroll={false} aria-current={x.id === n.id ? "true" : undefined} className={`block rounded-md px-2 py-2 hover:bg-raised ${x.id === n.id ? "bg-raised" : ""}`}><div className="flex items-baseline justify-between gap-3"><span className="font-medium">{x.name}</span><span className="font-display text-lg font-semibold">{x.total}</span></div><div className="mt-1 mb-1.5"><Meter pct={x.total} label={`Opportunity score for ${x.name}`} /></div><div className="flex items-center justify-between text-xs"><span className="text-muted">{x.measuredPct}% of score measured</span>{x.status !== "candidate" ? <Tag tone={x.status === "approved" ? "ok" : "bad"}>{x.status === "approved" ? "Approved" : "Rejected"}</Tag> : <Source p={x.provenance} />}</div></Link></li>)}</ol>
              : <p className="text-sm text-muted">Choose two or more categories to compare below. With a YouTube key, four criteria are measured from real search results. With an AI key, the rest are researched on the web.</p>}
          </Panel>
          <Panel title="Research more">
            <ActionForm action={discoverNiches} className="flex flex-col gap-3">
              <fieldset><legend className="mb-1 text-sm font-medium">Categories, up to six</legend>{CATEGORIES.map((c) => <Check key={c} name="categories[]" value={c} label={c} />)}</fieldset>
              <Field label="About you" hint="Skills, experience, hours, budget. It makes suggestions fit better."><textarea name="notes" className="input" maxLength={1000} /></Field>
              <button className="btn btn-primary">Research niches</button>
            </ActionForm>
          </Panel>
          <details className="panel p-4 sm:p-5"><summary className="font-display font-semibold">What matters to you</summary>
            <ActionForm action={saveWeights} className="mt-3 flex flex-col gap-2"><p className="text-sm text-muted">0 ignores a criterion, 10 counts it most.</p>{Object.entries(CRITERIA).map(([k, l]) => <label key={k} className="flex items-center justify-between gap-3 text-sm">{l}<input name={k} type="number" min={0} max={10} step={0.5} defaultValue={weights[k] ?? 1} className="input !w-20" /></label>)}<button className="btn mt-1">Save weights</button></ActionForm>
          </details>
        </div>
        {n ? (
          <div className="flex min-w-0 flex-col gap-6">
            <Panel>
              <div className="flex flex-wrap items-start justify-between gap-4"><div><div className="text-sm text-muted">{n.category}</div><h2 className="!text-2xl">{n.name}</h2><div className="mt-1"><Source p={n.provenance} /></div></div>
                <div className="text-right"><div className="font-display text-4xl font-bold">{n.total}<span className="text-lg font-normal text-muted"> / 100</span></div><div className="text-sm text-muted">{n.measuredPct}% rests on measured data</div></div></div>
              {n.provenance === "simulated" && <p className="mt-3 text-sm text-sim">These scores come from a built-in template. Use them to try the app, not to choose a niche.</p>}
              <div className="mt-4 flex flex-wrap gap-2">
                {n.status !== "approved" ? <ActionButton action={decideNicheAction} fields={{ id: n.id, status: "approved" }} className="btn btn-primary" confirm={list.some((x) => x.status === "approved") ? "This replaces the niche you approved before. Existing videos stay. Continue?" : undefined}>Approve this niche</ActionButton> : <ActionButton action={draftStrategyAction} className="btn btn-primary" confirm={channel.concept ? "This replaces the concept, audience, pillars, tone and tagline in your settings. Continue?" : undefined}>Draft channel strategy</ActionButton>}
                {n.status !== "rejected" && <ActionButton action={decideNicheAction} fields={{ id: n.id, status: "rejected" }}>Reject</ActionButton>}
                {n.status !== "candidate" && <ActionButton action={decideNicheAction} fields={{ id: n.id, status: "candidate" }} className="btn btn-quiet">Reopen</ActionButton>}
              </div>
            </Panel>
            <Panel title="How the score is made" note="Higher is always better for you. For competition, 10 means wide open.">
              <ul className="grid gap-x-8 gap-y-4 md:grid-cols-2">{n.scores.map((s) => <li key={s.criterion}><div className="flex items-baseline justify-between gap-2 text-sm"><span className="font-medium">{CRITERIA[s.criterion as Criterion]}</span><span className="flex items-center gap-2"><Source p={s.provenance}>{s.provenance === "live" ? "Measured" : undefined}</Source><b className="w-8 text-right tabular-nums">{s.score}</b></span></div><div className="my-1"><Meter pct={s.score * 10} label={CRITERIA[s.criterion as Criterion]} tone={s.provenance === "live" ? "bg-live" : s.provenance === "simulated" ? "bg-sim" : "bg-info"} /></div><p className="text-xs text-muted">{s.rationale}</p></li>)}</ul>
            </Panel>
            <Panel title="Profile"><div className="grid gap-5 md:grid-cols-2">
              <div className="flex flex-col gap-4 text-sm">{([["Target audience", n.profile.audience], ["Competitive landscape", n.profile.landscape], ["Search demand", n.profile.demand], ["How to be different", n.profile.differentiation], ["Production effort", n.profile.effort], ["Ad rates (estimate)", n.profile.rpmNote]] as const).map(([t, v]) => v && <div key={t}><h3>{t}</h3><p className="mt-1">{v}</p></div>)}</div>
              <div className="flex flex-col gap-4"><List title="Problems and interests" items={n.profile.problems} /><List title="Risks and limits" items={n.profile.risks} /><List title="Affiliate products" items={n.profile.affiliateProducts} /><List title="Sponsor categories" items={n.profile.sponsorCategories} /><List title="Digital products" items={n.profile.digitalProducts} /></div>
            </div></Panel>
            <Panel title={`${n.profile.topics.length} starting topics`}><ol className="list-decimal gap-x-8 pl-6 text-sm marker:text-muted md:columns-2">{n.profile.topics.map((t) => <li key={t} className="break-inside-avoid py-0.5">{t}</li>)}</ol></Panel>
            <Panel title="Evidence">
              {e?.sampledVideos ? <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">{([["Search phrase", e.query], ["Videos sampled", e.sampledVideos], ["Median views", compact(e.medianViews)], ["Median views a day", compact(e.medianViewsPerDay)], ["Median channel size", compact(e.medianSubscribers)], ["From small channels", `${Math.round((e.smallChannelShare ?? 0) * 100)}%`], ["Newer than 90 days", `${Math.round((e.recentShare ?? 0) * 100)}%`]] as const).map(([k, v]) => <div key={k}><dt className="text-muted">{k}</dt><dd className="font-medium">{v}</dd></div>)}</dl> : <p className="text-sm text-muted">No YouTube sample. Add a YouTube API key under Settings and research again to measure demand and competition.</p>}
              {e?.notes && <details className="mt-4"><summary className="text-sm font-medium">Web research notes</summary><p className="mt-2 text-sm whitespace-pre-wrap">{e.notes}</p></details>}
              {!!e?.sources.length && <ul className="mt-3 text-sm">{e.sources.map((s) => <li key={s.url} className="truncate"><a className="link" href={s.url} target="_blank" rel="noreferrer">{s.title}</a></li>)}</ul>}
            </Panel>
          </div>
        ) : <Empty title="No niches yet">Your comparison will appear here, best score first.</Empty>}
      </div>
    </>
  );
}
