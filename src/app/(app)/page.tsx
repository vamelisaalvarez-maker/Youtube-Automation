import { and, asc, count, desc, eq, gte, inArray, isNotNull } from "drizzle-orm";
import Link from "next/link";
import { Chart } from "@/components/charts";
import { LocalTime } from "@/components/client";
import { Empty, Header, Meter, Notice, Panel, STATUS_LABEL, Source, Stat, Status } from "@/components/ui";
import { db, schema } from "@/db";
import { ITEM_STATUSES } from "@/db/schema";
import { pageContext } from "@/lib/channel";
import { compact, isoDay, showDay } from "@/lib/format";
import { money } from "@/lib/money";
import { channelSeries, insights, rangeOf, totals } from "@/services/analytics";
import { approvedNiche } from "@/services/channels";
import { moneySummary, yppStatus } from "@/services/money";
import { getCredential } from "@/lib/credentials";

export default async function Overview({ searchParams }: { searchParams: Promise<{ denied?: string }> }) {
  const { channel, user } = await pageContext(), i = schema.items, today = isoDay(new Date());
  const [stages, soon, waiting, recent, series, ypp, cash, niche, learned, ai, tasks] = await Promise.all([
    db.select({ s: i.status, n: count() }).from(i).where(eq(i.channelId, channel.id)).groupBy(i.status),
    db.select().from(i).where(and(eq(i.channelId, channel.id), isNotNull(i.plannedFor), gte(i.plannedFor, today), inArray(i.status, ITEM_STATUSES.slice(0, 9) as never))).orderBy(asc(i.plannedFor)).limit(6),
    db.select().from(i).where(and(eq(i.channelId, channel.id), inArray(i.status, ["awaiting_review", "script_draft", "video_ready"]))).orderBy(desc(i.updatedAt)).limit(6),
    db.select({ p: schema.publications, title: i.title }).from(schema.publications).innerJoin(i, eq(i.id, schema.publications.itemId)).where(and(eq(i.channelId, channel.id), inArray(schema.publications.state, ["published", "scheduled", "processing"]))).orderBy(desc(schema.publications.updatedAt)).limit(5),
    channelSeries(channel.id, rangeOf(28)), yppStatus(channel), moneySummary(channel, `${new Date().getUTCFullYear()}-01-01`), approvedNiche(channel.id), insights(channel.id, 90), getCredential("ANTHROPIC_API_KEY"),
    db.select().from(schema.launchTasks).where(eq(schema.launchTasks.channelId, channel.id)).orderBy(asc(schema.launchTasks.position)),
  ]);
  const n = new Map(stages.map((s) => [s.s, s.n])), t = totals(series), total = stages.reduce((a, s) => a + s.n, 0), nextTask = tasks.find((x) => !x.doneAt), nextTier = ypp.tiers.find((x) => !x.joined);
  const making = (["script_approved", "production", "video_ready"] as const).reduce((a, s) => a + (n.get(s) ?? 0), 0);
  const actions: { text: string; href: string; why: string }[] = [];
  if (!niche) actions.push({ text: "Choose a niche", href: "/niches", why: "Strategy, ideas and scripts build on it." });
  else if (!channel.concept) actions.push({ text: "Draft your channel strategy", href: "/settings", why: "It keeps scripts and visuals consistent." });
  for (const w of waiting.filter((x) => x.status === "awaiting_review").slice(0, 2)) actions.push({ text: `Review "${w.title}"`, href: `/publishing?item=${w.id}`, why: "It can't be published without your approval." });
  if (niche && !total) actions.push({ text: "Create your first ideas", href: "/ideas", why: "Start with five and keep the best." });
  const ready = waiting.find((x) => x.status === "video_ready"); if (ready) actions.push({ text: `Prepare "${ready.title}" for publishing`, href: `/thumbnails?item=${ready.id}`, why: "The video is rendered. It needs a thumbnail and details." });
  const draft = waiting.find((x) => x.status === "script_draft"); if (draft) actions.push({ text: `Finish the script for "${draft.title}"`, href: `/scripts?item=${draft.id}`, why: "Add your own insight, then run the fact check." });
  const approved = soon.find((x) => x.status === "researching"); if (approved) actions.push({ text: `Write the script for "${approved.title}"`, href: `/scripts?item=${approved.id}`, why: `Planned for ${showDay(approved.plannedFor!)}.` });
  for (const x of learned.filter((l) => l.kind === "next").slice(0, 1)) actions.push({ text: x.text, href: "/ideas", why: "From your own results." });
  if (nextTask) actions.push({ text: nextTask.title, href: nextTask.href || "/launch", why: `Launch plan, due ${showDay(nextTask.dueOn)}.` });
  if (!tasks.length && total < 3) actions.push({ text: "Make a 30-day launch plan", href: "/launch", why: "It fits the work to the hours you have." });
  return (
    <>
      <Header title="Overview">{channel.concept || "Everything on this channel, from first idea to published video."}</Header>
      {(await searchParams).denied && <Notice tone="warn">Your role doesn&apos;t allow that page.</Notice>}
      {!ai && !channel.isDemo && <Notice tone="sim" title="AI writing isn't connected">Generated text comes from templates and is marked Simulated. {user.role === "owner" ? <Link href="/settings#integrations" className="link">Add an AI key</Link> : "Ask the owner to add an AI key"}, or write everything yourself. Every step works either way.</Notice>}

      <section aria-label="Videos by stage" className="panel mb-6 overflow-x-auto" tabIndex={0}>
        <ol className="grid min-w-[60rem] grid-cols-11">
          {ITEM_STATUSES.map((s) => { const c = n.get(s) ?? 0, hot = s === "awaiting_review" && c > 0; return <li key={s} className="border-r border-line last:border-0"><Link href={`/ideas?status=${s}`} className={`flex h-full flex-col justify-between gap-2 p-3 hover:bg-raised ${hot ? "bg-accent text-[#1a1705] hover:!bg-[#ffe06a]" : ""}`}><span className={`font-display text-2xl font-semibold ${c ? "" : "text-[#5c687b]"}`}>{c}</span><span className={`text-xs leading-snug ${hot ? "font-semibold" : "text-muted"}`}>{STATUS_LABEL[s]}</span></Link></li>; })}
        </ol>
      </section>

      <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr]">
        <Panel title="Next steps">
          {actions.length ? <ol className="divide-y divide-line">{actions.slice(0, 6).map((a, k) => <li key={k} className="py-2.5 first:pt-0 last:pb-0"><Link href={a.href} className="font-medium hover:underline">{a.text}</Link><div className="text-sm text-muted">{a.why}</div></li>)}</ol> : <p className="text-muted">Nothing is waiting on you. A good moment to plan the next videos.</p>}
        </Panel>
        <Panel title="Coming up" actions={<Link href="/calendar" className="link text-sm">Calendar</Link>}>
          {soon.length ? <ul className="divide-y divide-line">{soon.map((x) => <li key={x.id} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0"><span className="w-24 flex-none text-sm text-muted">{showDay(x.plannedFor!).replace(/,? \d{4}$/, "")}</span><span className="min-w-0 flex-1"><Link href={`/scripts?item=${x.id}`} className="hover:underline">{x.title}</Link></span><Status s={x.status} /></li>)}</ul> : <Empty title="No dates planned" action={<Link href="/calendar" className="btn">Plan the calendar</Link>} />}
        </Panel>
        <Panel title="Last 28 days" className="lg:col-span-2" note={t.days ? <Source p={t.provenance} /> : undefined} actions={<Link href="/analytics" className="link text-sm">All analytics</Link>}>
          {t.days ? <div className="grid gap-6 lg:grid-cols-[14rem_1fr]"><div className="grid grid-cols-2 gap-4 lg:grid-cols-1"><Stat label="Views" value={compact(t.views)} /><Stat label="Watch hours" value={compact(Math.round(t.watchMinutes / 60))} /><Stat label="Net new subscribers" value={compact(t.subsNet)} /><Stat label="Being produced" value={making} note={`${(n.get("published") ?? 0) + (n.get("performance_review") ?? 0)} published`} /></div><Chart caption="Views each day" labels={series.map((s) => showDay(s.day).replace(/,? \d{4}$/, ""))} series={[{ name: "Views", values: series.map((s) => s.views) }]} /></div>
            : <Empty title="No analytics yet" action={<Link href="/settings#youtube" className="btn">Connect YouTube</Link>}>Figures appear here after you connect your channel. Nothing is filled in until then.</Empty>}
        </Panel>
        <Panel title="Partner program progress" note={ypp.provenance ? <Source p={ypp.provenance} /> : undefined} actions={<Link href="/monetization" className="link text-sm">Details</Link>}>
          {nextTier ? <div className="flex flex-col gap-3">{nextTier.must.concat(nextTier.either).map((b) => <div key={b.label}><div className="mb-1 flex justify-between text-sm"><span>{b.label}</span><span className="text-muted">{b.have == null ? "No data" : compact(b.have)} of {compact(b.need)}</span></div><Meter pct={b.pct} label={b.label} tone={b.met ? "bg-live" : "bg-accent"} /></div>)}</div> : <p className="text-sm text-muted">This channel is in the full program.</p>}
        </Panel>
        <Panel title="Money this year" note="Only amounts you recorded" actions={<Link href="/monetization" className="link text-sm">Tracker</Link>}>
          <div className="grid grid-cols-3 gap-3"><Stat label="Revenue" value={money(cash.total.gross, channel.currency)} /><Stat label="Costs and fees" value={money(cash.total.expenses + cash.total.fees, channel.currency)} /><Stat label="Net" value={money(cash.total.net, channel.currency)} /></div>
          {cash.sources.length > 0 && <ul className="mt-4 divide-y divide-line text-sm">{cash.sources.slice(0, 4).map((s) => <li key={s.source} className="flex justify-between py-1.5"><span>{s.source}</span><span className="tabular-nums">{money(s.amount, channel.currency)}</span></li>)}</ul>}
        </Panel>
        {recent.length > 0 && <Panel title="On YouTube" className="lg:col-span-2" actions={<Link href="/publishing" className="link text-sm">Publishing</Link>}><ul className="divide-y divide-line">{recent.map(({ p, title }) => <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2"><span className="min-w-0 flex-1">{title}</span><span className="text-sm text-muted">{p.state === "scheduled" && p.publishAt ? <LocalTime at={p.publishAt.toISOString()} /> : p.state} {p.mode === "manual" && "(uploaded by hand)"}</span>{p.ytVideoId && <a className="link text-sm" href={`https://www.youtube.com/watch?v=${p.ytVideoId}`} rel="noreferrer" target="_blank">Watch</a>}</li>)}</ul></Panel>}
      </div>
    </>
  );
}
