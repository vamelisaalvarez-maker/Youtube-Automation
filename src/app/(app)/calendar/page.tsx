import { and, asc, eq, gte, isNull, lte } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, Dialog } from "@/components/client";
import { Empty, Field, Header, Panel, Select, Status, Tag } from "@/components/ui";
import { db, schema } from "@/db";
import { pageContext } from "@/lib/channel";
import { addDays, isoDay, showDay } from "@/lib/format";
import { approvedNiche } from "@/services/channels";
import { LOCKED } from "@/services/ideas";
import { fillCalendarAction, planItemAction } from "../../actions";

export const metadata: Metadata = { title: "Content calendar" };
type Item = typeof schema.items.$inferSelect;
export default async function Calendar({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { channel } = await pageContext(), q = (await searchParams).month, today = isoDay(new Date()), i = schema.items;
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(q ?? "") ? q! : today.slice(0, 7), first = `${month}-01`, d0 = new Date(first + "T00:00:00Z");
  const shift = (n: number) => { const d = new Date(d0); d.setUTCMonth(d.getUTCMonth() + n); return isoDay(d).slice(0, 7); };
  const start = addDays(first, -((d0.getUTCDay() + 6) % 7)), last = addDays(`${shift(1)}-01`, -1), weeks = Math.ceil((Date.parse(last) - Date.parse(start) + 864e5) / 864e5 / 7), days = Array.from({ length: weeks * 7 }, (_, k) => addDays(start, k));
  const [rows, loose, niche] = await Promise.all([
    db.select().from(i).where(and(eq(i.channelId, channel.id), gte(i.plannedFor, start), lte(i.plannedFor, days.at(-1)!))).orderBy(asc(i.plannedFor), asc(i.createdAt)),
    db.select().from(i).where(and(eq(i.channelId, channel.id), isNull(i.plannedFor))).orderBy(asc(i.createdAt)).limit(50), approvedNiche(channel.id),
  ]);
  const name = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(d0);
  return (
    <>
      <Header title="Content calendar" actions={niche && <Dialog title="Plan the calendar" label="Plan 30, 60 or 90 days" className="btn btn-primary"><ActionForm action={fillCalendarAction} className="grid grid-cols-2 gap-3"><Field label="Period"><Select name="days" options={{ 30: "30 days", 60: "60 days", 90: "90 days" }} /></Field><Field label="Starting"><input type="date" name="start" defaultValue={today} min={today} required className="input" /></Field><Field label="Long-form a week"><input name="longPerWeek" type="number" min={0} max={7} step={0.5} defaultValue={1} className="input" /></Field><Field label="Shorts a week"><input name="shortsPerWeek" type="number" min={0} max={14} step={0.5} defaultValue={1} className="input" /></Field><p className="col-span-2 text-sm text-muted">Unscheduled ideas are placed first. New ones are written only for empty slots, and filled slots stay as they are. Choose a pace you can keep: a few good videos beat many thin ones.</p><button className="btn btn-primary col-span-2">Fill the calendar</button></ActionForm></Dialog>}>Dates are your plan. Nothing goes to YouTube until you approve and publish it.</Header>
      <div className="mb-4 flex items-center gap-2"><Link className="btn" href={`/calendar?month=${shift(-1)}`} aria-label="Previous month">‹</Link><h2 className="min-w-40 text-center">{name}</h2><Link className="btn" href={`/calendar?month=${shift(1)}`} aria-label="Next month">›</Link>{month !== today.slice(0, 7) && <Link className="btn btn-quiet" href="/calendar">Today</Link>}</div>
      <div className="panel hidden overflow-hidden md:block">
        <div className="grid grid-cols-7 border-b border-line text-sm text-muted">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="px-2 py-1.5">{d}</div>)}</div>
        <div className="grid grid-cols-7">{days.map((d, k) => <div key={d} className={`min-h-28 min-w-0 p-1.5 ${k % 7 ? "border-l" : ""} ${k > 6 ? "border-t" : ""} border-line ${d.startsWith(month) ? "" : "bg-base/60"}`}><div className={`mb-1 inline-block rounded px-1 text-xs ${d === today ? "bg-accent font-bold text-[#1a1705]" : "text-muted"}`}>{Number(d.slice(8))}</div>{rows.filter((r) => r.plannedFor === d).map((r) => <Entry key={r.id} r={r} />)}</div>)}</div>
      </div>
      <div className="md:hidden">{rows.filter((r) => r.plannedFor!.startsWith(month)).length ? <ul className="flex flex-col gap-2">{rows.filter((r) => r.plannedFor!.startsWith(month)).map((r) => <li key={r.id} className="panel p-3"><div className="mb-1 text-sm text-muted">{showDay(r.plannedFor!)}</div><Entry r={r} /></li>)}</ul> : <Empty title={`Nothing planned in ${name}`} />}</div>
      {loose.length > 0 && <Panel title="Without a date" className="mt-6"><ul className="divide-y divide-line">{loose.map((r) => <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2"><Link href={`/ideas?id=${r.id}`} className="min-w-0 flex-1 basis-60 hover:underline">{r.title}</Link><Move r={r} /></li>)}</ul></Panel>}
      {!rows.length && !loose.length && !niche && <Empty title="Start with a niche" action={<Link className="btn btn-primary" href="/niches">Go to niche research</Link>}>Then plan 30, 60 or 90 days in one go.</Empty>}
    </>
  );
}
const Move = ({ r }: { r: Item }) => <ActionForm action={planItemAction} className="flex flex-wrap gap-2"><input type="hidden" name="itemId" value={r.id} /><input type="date" name="plannedFor" aria-label={`Date for ${r.title}`} defaultValue={r.plannedFor ?? ""} className="input !w-40" /><button className="btn">Save date</button></ActionForm>;
function Entry({ r }: { r: Item }) {
  return <Dialog title={r.title} className={`mb-1 block w-full truncate rounded border-l-[3px] bg-raised px-1.5 py-1 text-left text-xs hover:bg-[#2e3543] ${r.format === "short" ? "border-info" : "border-accent"}`} label={<><span className="sr-only">{r.format === "short" ? "Short: " : "Video: "}</span>{r.title}</>}><div className="flex flex-col gap-4"><div className="flex flex-wrap items-center gap-2"><Status s={r.status} /><Tag>{r.format === "short" ? "Short" : "Long-form"}</Tag></div>{r.brief.angle && <p className="text-sm">{r.brief.angle}</p>}{LOCKED.includes(r.status) ? <p className="text-sm text-muted">Already on YouTube. Change its date in YouTube Studio.</p> : <Move r={r} />}<div className="flex gap-2"><Link className="btn" href={`/ideas?id=${r.id}`}>Open idea</Link><Link className="btn" href={`/scripts?item=${r.id}`}>Open script</Link></div></div></Dialog>;
}
