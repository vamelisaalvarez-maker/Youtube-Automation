import { and, desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton, ActionForm, Dialog } from "@/components/client";
import { Empty, Field, Header, Panel, STATUS_LABEL, Select, Source, Status, Tag } from "@/components/ui";
import { db, schema } from "@/db";
import { ITEM_STATUSES, type ItemStatus } from "@/db/schema";
import { pageContext } from "@/lib/channel";
import { showDay } from "@/lib/format";
import { approvedNiche } from "@/services/channels";
import { LOCKED, MANUAL_STATUSES, VIDEO_FORMATS } from "@/services/ideas";
import { createIdeaAction, decideIdeaAction, deleteItemAction, generateIdeasAction, planItemAction, saveIdea } from "../../actions";

export const metadata: Metadata = { title: "Content ideas" };
export default async function Ideas({ searchParams }: { searchParams: Promise<{ id?: string; status?: string; format?: string }> }) {
  const { channel } = await pageContext(), q = await searchParams, i = schema.items;
  const status = ITEM_STATUSES.find((s) => s === q.status), format = q.format === "short" || q.format === "long" ? q.format : undefined;
  const [rows, niche] = await Promise.all([db.select().from(i).where(and(eq(i.channelId, channel.id), status ? eq(i.status, status) : undefined, format ? eq(i.format, format) : undefined)).orderBy(desc(i.createdAt), i.id).limit(200), approvedNiche(channel.id)]);
  const x = rows.find((r) => r.id === q.id) ?? rows[0], keep = `${status ? `&status=${status}` : ""}${format ? `&format=${format}` : ""}`;
  return (
    <>
      <Header title="Content ideas" actions={niche && <Dialog title="Add your own idea" label="Add your own idea"><ActionForm action={createIdeaAction} reset className="flex flex-col gap-3"><Field label="Working title"><input name="title" required maxLength={100} className="input" /></Field><Field label="Main keyword" hint="What a viewer would type into search"><input name="primaryKeyword" required maxLength={100} className="input" /></Field><Field label="Type"><Select name="format" options={{ long: "Long-form video", short: "Short" }} /></Field><button className="btn btn-primary">Add idea</button></ActionForm></Dialog>}>{niche ? <>Built on your niche, {niche.name}. Keep what you would enjoy making, and delete the rest.</> : "Ideas are built on an approved niche."}</Header>
      {!niche ? <Empty title="Approve a niche first" action={<Link href="/niches" className="btn btn-primary">Go to niche research</Link>}>It gives ideas an audience and a purpose.</Empty> : (
        <div className="grid items-start gap-6 lg:grid-cols-[21rem_1fr]">
          <div className="flex min-w-0 flex-col gap-6">
            <Panel title="Generate ideas"><ActionForm action={generateIdeasAction} className="grid grid-cols-2 gap-3"><Field label="Type"><Select name="format" options={{ long: "Long-form", short: "Shorts" }} /></Field><Field label="Strategy"><Select name="strategy" options={{ evergreen: "Evergreen", trending: "Timely" }} /></Field><Field label="How many"><input name="count" type="number" min={1} max={20} defaultValue={5} className="input" /></Field><Field label="Theme or series" className="col-span-2" hint="Optional"><input name="theme" maxLength={500} className="input" /></Field><button className="btn btn-primary col-span-2">Generate</button></ActionForm></Panel>
            <Panel title={`${rows.length} ${rows.length === 1 ? "video" : "videos"}`}>
              <form className="mb-3 grid grid-cols-[1fr_1fr_auto] gap-2"><select name="status" defaultValue={status ?? ""} aria-label="Stage" className="input"><option value="">All stages</option>{ITEM_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select><select name="format" defaultValue={format ?? ""} aria-label="Type" className="input"><option value="">All types</option><option value="long">Long-form</option><option value="short">Shorts</option></select><button className="btn">Filter</button></form>
              {rows.length ? <ul className="-mx-2 max-h-[70dvh] overflow-y-auto">{rows.map((r) => <li key={r.id}><Link scroll={false} href={`/ideas?id=${r.id}${keep}`} aria-current={r.id === x?.id ? "true" : undefined} className={`block rounded-md px-2 py-2 hover:bg-raised ${r.id === x?.id ? "bg-raised" : ""}`}><div className="text-sm font-medium">{r.title}</div><div className="mt-1 flex flex-wrap items-center gap-2"><Status s={r.status} />{r.format === "short" && <Tag>Short</Tag>}{r.plannedFor && <span className="text-xs text-muted">{showDay(r.plannedFor)}</span>}</div></Link></li>)}</ul> : <p className="text-sm text-muted">Nothing here yet.</p>}
            </Panel>
          </div>
          {x ? <Detail x={x} key={x.id} pillars={channel.pillars} /> : <Empty title="No ideas yet">Generate a few, or add your own.</Empty>}
        </div>
      )}
    </>
  );
}
const T = ({ name, label, v, rows, hint }: { name: string; label: string; v: string; rows?: boolean; hint?: string }) => <Field label={label} hint={hint} className={rows ? "sm:col-span-2" : ""}>{rows ? <textarea name={name} defaultValue={v} className="input" /> : <input name={name} defaultValue={v} className="input" />}</Field>;
function Detail({ x, pillars }: { x: typeof schema.items.$inferSelect; pillars: string[] }) {
  const b = x.brief, locked = LOCKED.includes(x.status), id = { itemId: x.id };
  return (
    <Panel title={x.title} note={<Source p={x.provenance} />} actions={<><Status s={x.status} />{!locked && <ActionButton action={deleteItemAction} fields={id} className="btn btn-danger" confirm={`Delete "${x.title}" with its script, videos and thumbnails?`}>Delete</ActionButton>}</>}>
      <div className="mb-5 flex flex-wrap items-end gap-3 border-b border-line pb-5">
        {(MANUAL_STATUSES as ItemStatus[]).includes(x.status) && <ActionButton action={decideIdeaAction} fields={{ ...id, approve: String(x.status === "idea") }} className={x.status === "idea" ? "btn btn-primary" : "btn"}>{x.status === "idea" ? "Approve this idea" : "Move back to ideas"}</ActionButton>}
        {x.status !== "idea" && <Link href={`/scripts?item=${x.id}`} className="btn btn-primary">Open script</Link>}
        <ActionForm action={planItemAction} className="flex flex-wrap items-end gap-2"><input type="hidden" name="itemId" value={x.id} /><Field label="Publishing date"><input key={x.plannedFor} type="date" name="plannedFor" defaultValue={x.plannedFor ?? ""} disabled={locked} className="input" /></Field><button className="btn" disabled={locked}>Save date</button></ActionForm>
      </div>
      <ActionForm action={saveIdea}>
        <fieldset key={JSON.stringify([x.title, x.brief, x.strategy])} disabled={locked} className="grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="itemId" value={x.id} />
          <Field label="Video title" className="sm:col-span-2"><input name="title" defaultValue={x.title} required maxLength={100} className="input" /></Field>
          <T name="primaryKeyword" label="Primary keyword" v={b.primaryKeyword} /><T name="secondaryKeywords" label="Secondary keywords" v={b.secondaryKeywords.join(", ")} hint="Separated by commas" />
          <T name="audience" label="Target audience" v={b.audience} /><T name="intent" label="Search intent" v={b.intent} />
          <T name="problem" label="Viewer's problem" v={b.problem} rows /><T name="angle" label="Unique angle" v={b.angle} rows hint="What you add that others don't" />
          <Field label="Video format"><select name="videoFormat" defaultValue={b.videoFormat} className="input">{[...new Set([b.videoFormat, ...VIDEO_FORMATS])].map((f) => <option key={f}>{f}</option>)}</select></Field>
          <Field label="Length in minutes"><input name="durationMinutes" type="number" step="0.25" min="0.25" max="180" defaultValue={b.durationMinutes} className="input" /></Field>
          <T name="hook" label="Opening hook" v={b.hook} rows /><T name="talkingPoints" label="Main talking points" v={b.talkingPoints.join("\n")} rows hint="One on each line" />
          <T name="cta" label="Call to action" v={b.cta} /><T name="monetization" label="Monetization opportunity" v={b.monetization} />
          <Field label="Production complexity"><Select name="complexity" value={b.complexity} options={{ low: "Low", medium: "Medium", high: "High" }} /></Field>
          <Field label="Strategy"><Select name="strategy" value={x.strategy} options={{ evergreen: "Evergreen", trending: "Timely" }} /></Field>
          <Field label="Content pillar" hint="Used to compare results by topic"><input name="pillar" defaultValue={b.pillar} list="pillars" className="input" /><datalist id="pillars">{pillars.map((p) => <option key={p} value={p} />)}</datalist></Field>
          <div className="sm:col-span-2"><button className="btn">Save changes</button>{locked && <p className="mt-2 text-sm text-muted">Locked, because the video is already on YouTube.</p>}</div>
        </fieldset>
      </ActionForm>
    </Panel>
  );
}
