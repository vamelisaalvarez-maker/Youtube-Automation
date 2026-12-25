import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton, ActionForm, Dialog } from "@/components/client";
import { Empty, Field, Header, Panel, Scroll, Source } from "@/components/ui";
import { pageContext } from "@/lib/channel";
import { clock, compact, showDay } from "@/lib/format";
import { listCompetitors, outliers } from "@/services/competitors";
import { listReports } from "@/services/reports";
import { ReportView } from "@/components/report";
import { addCompetitorAction, addManualCompetitorAction, removeCompetitor, runWorkflowAction } from "../../actions";

export const metadata: Metadata = { title: "Competitor intelligence" };
export default async function Competitors() {
  const { channel } = await pageContext(), [rows, reports] = await Promise.all([listCompetitors(channel.id), listReports(channel.id, "competitors")]);
  const hits = outliers(rows), questions = [...new Set(rows.flatMap((r) => r.questions))].slice(0, 15), synced = rows.some((r) => r.videos.length);
  return (
    <>
      <Header title="Competitor intelligence" actions={rows.some((r) => r.provenance === "live") && <><ActionButton action={runWorkflowAction} fields={{ type: "competitors.sync" }}>Update from YouTube</ActionButton><ActionButton action={runWorkflowAction} fields={{ type: "competitors.report" }} className="btn btn-primary" disabled={!synced}>Create report</ActionButton></>}>Public figures from YouTube&apos;s official API. Use them to find gaps and to be different, never to copy.</Header>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <Panel title="Tracked channels" note="Based on up to 30 recent uploads each">
            {rows.length ? <Scroll><table className="tbl"><thead><tr><th>Channel</th><th className="num">Subscribers</th><th className="num">Median views</th><th className="num">Uploads a week</th><th className="num">Engagement</th><th className="num">Typical length</th><th className="num">Shorts</th><th>Updated</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{rows.map((r) => <tr key={r.id}><td className="min-w-44"><a className="link font-medium" href={r.url} target="_blank" rel="noreferrer">{r.title}</a><div><Source p={r.provenance} /></div>{r.notes && <p className="mt-1 text-xs text-muted">{r.notes}</p>}</td><td className="num">{r.subscribers == null ? "Hidden" : compact(r.subscribers)}</td><td className="num">{compact(r.stats?.medianViews)}</td><td className="num">{r.stats?.perWeek ?? "–"}</td><td className="num">{r.stats?.engagementPct == null ? "–" : `${r.stats.engagementPct}%`}</td><td className="num">{r.stats ? clock(r.stats.medianDuration) : "–"}</td><td className="num">{r.stats ? `${Math.round(r.stats.shortShare * 100)}%` : "–"}</td><td className="whitespace-nowrap text-muted">{r.lastSyncedAt ? showDay(r.lastSyncedAt) : "Not yet"}</td><td><ActionButton action={removeCompetitor} fields={{ id: r.id }} className="btn btn-quiet" confirm={`Stop tracking ${r.title}?`}>Remove</ActionButton></td></tr>)}</tbody></table></Scroll>
              : <Empty title="No channels yet">Add three to five channels that your future viewers already watch. Include some small ones.</Empty>}
          </Panel>
          {hits.length > 0 && <Panel title="Videos that beat their channel's usual result" note="Compared with the same channel's median, so big channels don't dominate. Look for the idea behind it, not the wording."><ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{hits.map((h) => <li key={h.id}><a href={`https://www.youtube.com/watch?v=${h.ytVideoId}`} target="_blank" rel="noreferrer" className="group block">
            { }
            {h.thumbnailUrl && <img src={h.thumbnailUrl} alt="" loading="lazy" className="aspect-video w-full rounded-md object-cover" />}<div className="mt-1.5 text-sm font-medium group-hover:underline">{h.title}</div></a><div className="text-xs text-muted">{h.channel}, {h.times.toFixed(1)}x its median, {compact(h.views)} views</div></li>)}</ul></Panel>}
          {reports[0] ? <Panel title="Latest report" note={<Source p={reports[0].provenance} />} actions={<Link className="link text-sm" href={`/reports?id=${reports[0].id}`}>Open in reports</Link>}><ReportView body={reports[0].body} /></Panel> : synced && <Empty title="No report yet">Create one to get content gaps, keyword opportunities, rising topics and ways to be different.</Empty>}
        </div>
        <div className="flex flex-col gap-6">
          <Panel title="Add a channel"><ActionForm action={addCompetitorAction} reset className="flex flex-col gap-3"><Field label="Handle or link" hint="Such as @name. Needs a YouTube API key."><input name="channel" required className="input" /></Field><button className="btn btn-primary">Add and fetch</button></ActionForm>
            <div className="mt-3"><Dialog title="Add a channel by hand" label="Add by hand, without a key"><ActionForm action={addManualCompetitorAction} reset className="flex flex-col gap-3"><Field label="Channel name"><input name="title" required className="input" /></Field><Field label="Link"><input name="url" type="url" required className="input" placeholder="https://www.youtube.com/@name" /></Field><Field label="Subscribers, as shown on YouTube"><input name="subscribers" type="number" min={0} className="input" /></Field><Field label="What you noticed"><textarea name="notes" className="input" /></Field><button className="btn btn-primary">Add channel</button></ActionForm></Dialog></div></Panel>
          {questions.length > 0 && <Panel title="What viewers ask" note="From public comments. Names aren't stored."><ul className="flex flex-col gap-2 text-sm">{questions.map((q) => <li key={q} className="border-l-2 border-line pl-3">{q}</li>)}</ul></Panel>}
        </div>
      </div>
    </>
  );
}
