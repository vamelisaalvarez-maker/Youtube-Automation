import { and, desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { ActionButton, ActionForm, LocalTime } from "@/components/client";
import { ScheduleFields } from "@/components/schedule-fields";
import { Header, Notice, Panel, Scroll, Tabs, Tag } from "@/components/ui";
import { db, schema } from "@/db";
import { pageContext } from "@/lib/channel";
import { workerOnline } from "@/services/health";
import { HUMAN_ONLY, JOB_NAMES, listSchedules } from "@/services/workflows";
import { cancelJob, retryJob, runWorkflowAction, saveScheduleAction } from "../../actions";

export const metadata: Metadata = { title: "Automation workflows" };
const ACTIONS = { generated: "Made", changed: "Changed", approved: "Approved", rejected: "Sent back", published: "Published", failed: "Failed", synced: "Updated", connected: "Connected" };
const STATUS = { queued: ["Waiting", ""], running: ["Running", "warn"], succeeded: ["Done", "ok"], failed: ["Failed", "bad"], cancelled: ["Cancelled", ""] } as const;
export default async function Automation({ searchParams }: { searchParams: Promise<{ log?: string }> }) {
  const { channel } = await pageContext(), q = (await searchParams).log, filter = q && q in ACTIONS ? (q as keyof typeof ACTIONS) : undefined, a = schema.activity;
  const [plans, jobs, log, online] = await Promise.all([listSchedules(channel.id), db.select({ j: schema.jobs, item: schema.items.title }).from(schema.jobs).leftJoin(schema.items, eq(schema.items.id, schema.jobs.itemId)).where(eq(schema.jobs.channelId, channel.id)).orderBy(desc(schema.jobs.createdAt)).limit(40), db.select().from(a).where(and(eq(a.channelId, channel.id), filter ? eq(a.action, filter) : undefined)).orderBy(desc(a.createdAt)).limit(100), workerOnline()]);
  return (
    <>
      <Header title="Automation workflows">Let the app prepare work on a schedule. Decisions that matter stay with you.</Header>
      {!online && <Notice tone="warn" title="The background worker isn't running">Workflows, AI drafts and renders wait until it does. Start it with <code className="rounded bg-base px-1">npm run worker</code> next to the website, or start both with <code className="rounded bg-base px-1">npm run start:all</code>.</Notice>}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Panel title="Workflows"><ul className="divide-y divide-line">{plans.map((p) => <li key={p.type} className="grid gap-x-6 gap-y-3 py-4 first:pt-0 last:pb-0 lg:grid-cols-[1fr_22rem]"><div><div className="flex items-center gap-2"><h3>{p.name}</h3><Tag tone={p.enabled ? "ok" : ""}>{p.enabled ? "On" : "Off"}</Tag></div><p className="text-sm text-muted">{p.what}{p.needs && ` Needs: ${p.needs.toLowerCase().replace("youtube api", "YouTube API")}.`}</p><div className="mt-1 text-xs text-muted">{p.enabled && p.nextRunAt && <>Next: <LocalTime at={p.nextRunAt.toISOString()} /> </>}{p.lastRunAt && <>Last: <LocalTime at={p.lastRunAt.toISOString()} /></>}</div><div className="mt-2"><ActionButton action={runWorkflowAction} fields={{ type: p.type }}>Run now</ActionButton></div></div>
          <ActionForm action={saveScheduleAction} className="flex flex-col gap-2"><input type="hidden" name="type" value={p.type} /><ScheduleFields key={`${p.cron}${p.timezone}${p.enabled}`} cron={p.cron} timezone={p.timezone} enabled={p.enabled} saved={!!p.nextRunAt || p.enabled} /></ActionForm></li>)}</ul></Panel>
        <Panel title="Always left to you"><ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm marker:text-accent">{HUMAN_ONLY.map((h) => <li key={h}>{h}</li>)}</ul><p className="mt-4 text-sm text-muted">AI drafts use your Anthropic credit each time they run. Turn on only what you will read.</p></Panel>
        <Panel id="jobs" className="scroll-mt-20 xl:col-span-2" title="Recent work"><Scroll><table className="tbl"><thead><tr><th>Task</th><th>Status</th><th>Result</th><th>Started</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{jobs.map(({ j, item }) => <tr key={j.id}><td>{JOB_NAMES[j.type] ?? j.type}{item && <div className="max-w-60 truncate text-xs text-muted">{item}</div>}</td><td><Tag tone={STATUS[j.status][1]}>{STATUS[j.status][0]}</Tag>{j.attempts > 1 && <div className="text-xs text-muted">Try {j.attempts} of {j.maxAttempts}</div>}</td><td className={`max-w-md ${j.status === "failed" ? "text-bad" : "text-muted"}`}>{j.error ?? j.result ?? j.progress}</td><td className="whitespace-nowrap text-muted"><LocalTime at={(j.status === "queued" ? j.runAt : j.createdAt).toISOString()} /></td><td>{j.status === "failed" && !j.type.startsWith("publish.") && <ActionButton action={retryJob} fields={{ id: j.id }}>Try again</ActionButton>}{j.status === "queued" && !j.type.startsWith("publish.") && <ActionButton action={cancelJob} fields={{ id: j.id }}>Cancel</ActionButton>}</td></tr>)}{!jobs.length && <tr><td colSpan={5} className="text-muted">Nothing has run yet.</td></tr>}</tbody></table></Scroll></Panel>
        <Panel className="xl:col-span-2" title="Activity log" note="What was made, changed, approved and published, and by whom"><div className="mb-3"><Tabs active={filter ?? "all"} items={[{ id: "all", label: "All", href: "/automation" }, ...Object.entries(ACTIONS).map(([id, label]) => ({ id, label, href: `/automation?log=${id}` }))]} /></div><ul className="divide-y divide-line text-sm">{log.map((l) => <li key={l.id} className="flex flex-wrap gap-x-4 py-2"><span className="w-40 flex-none text-muted"><LocalTime at={l.createdAt.toISOString()} /></span><span className="w-24 flex-none"><Tag tone={l.action === "failed" ? "bad" : l.action === "approved" || l.action === "published" ? "ok" : ""}>{ACTIONS[l.action]}</Tag></span><span className="min-w-0 flex-1 basis-60">{l.summary} <span className="text-muted">by {l.actor}</span></span></li>)}{!log.length && <li className="py-2 text-muted">Nothing here yet.</li>}</ul></Panel>
      </div>
    </>
  );
}
