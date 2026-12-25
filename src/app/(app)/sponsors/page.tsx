import { desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton, ActionForm, CopyButton, Dialog } from "@/components/client";
import { Empty, Field, Header, Panel, Select, Source, Tag } from "@/components/ui";
import { db, schema } from "@/db";
import { SPONSOR_STAGES } from "@/db/schema";
import { pageContext } from "@/lib/channel";
import { isoDay, showDay } from "@/lib/format";
import { CURRENCIES, fromMinor, money } from "@/lib/money";
import { listSponsors, priceEstimate } from "@/services/partners";
import { addSponsor, deleteSponsor, researchSponsorAction, saveSponsor } from "../../actions";

export const metadata: Metadata = { title: "Sponsorship CRM" };
const STAGE = { prospect: "Prospect", contacted: "Contacted", negotiating: "Negotiating", agreed: "Agreed", delivering: "Delivering", completed: "Completed", declined: "Declined" };
export default async function Sponsors({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { channel } = await pageContext(), [{ id }, list, est, items] = await Promise.all([searchParams, listSponsors(channel.id), priceEstimate(channel.id), db.select({ id: schema.items.id, title: schema.items.title }).from(schema.items).where(eq(schema.items.channelId, channel.id)).orderBy(desc(schema.items.updatedAt)).limit(100)]);
  const s = list.find((x) => x.id === id) ?? list[0], today = isoDay(new Date());
  return (
    <>
      <Header title="Sponsorship CRM" actions={<Dialog title="Add a possible sponsor" label="Add sponsor" className="btn btn-primary"><ActionForm action={addSponsor} reset className="flex flex-col gap-3"><Field label="Brand"><input name="brand" required maxLength={120} className="input" /></Field><Field label="Category"><input name="category" maxLength={100} className="input" /></Field><Field label="Website"><input name="website" type="url" className="input" placeholder="https://" /></Field><button className="btn btn-primary">Add</button></ActionForm></Dialog>}>Track brands from first idea to delivered campaign. You send every message yourself.</Header>
      {!s ? <Empty title="No sponsors yet">Start with brands that fit your niche and that you would use yourself.</Empty> : <>
        <div className="mb-6 flex snap-x gap-3 overflow-x-auto pb-2">{SPONSOR_STAGES.map((st) => { const col = list.filter((x) => x.stage === st); return <section key={st} aria-label={STAGE[st]} className="w-52 flex-none snap-start"><h2 className="mb-2 flex justify-between !text-sm"><span>{STAGE[st]}</span><span className="text-muted">{col.length || ""}</span></h2><ul className="flex min-h-16 flex-col gap-2 rounded-lg bg-surface p-2">{col.map((x) => <li key={x.id}><Link scroll={false} href={`/sponsors?id=${x.id}`} aria-current={x.id === s.id ? "true" : undefined} className={`block rounded-md border bg-raised p-2.5 text-sm ${x.id === s.id ? "border-accent" : "border-transparent hover:border-line"}`}><div className="font-medium">{x.brand}</div>{x.priceMinor != null && <div className="text-muted">{money(x.priceMinor, x.currency)}</div>}{x.nextStepOn && <div className={x.nextStepOn < today ? "text-warn" : "text-muted"}>Next: {showDay(x.nextStepOn)}</div>}</Link></li>)}</ul></section>; })}</div>
        <div className="grid items-start gap-6 xl:grid-cols-[1.3fr_1fr]">
          <Panel title={s.brand} actions={<ActionButton action={deleteSponsor} fields={{ id: s.id }} className="btn btn-danger" confirm={`Delete ${s.brand} and its history?`}>Delete</ActionButton>}>
            <ActionForm key={s.id} action={saveSponsor}><div key={+s.updatedAt} className="grid gap-4 sm:grid-cols-2"><input type="hidden" name="id" value={s.id} />
              <Field label="Brand"><input name="brand" defaultValue={s.brand} required className="input" /></Field><Field label="Stage"><Select name="stage" value={s.stage} options={STAGE} /></Field>
              <Field label="Category"><input name="category" defaultValue={s.category} className="input" /></Field><Field label="Website"><input name="website" type="url" defaultValue={s.website} className="input" /></Field>
              <Field label="Contact person"><input name="contactName" defaultValue={s.contactName} className="input" /></Field><Field label="Contact email"><input name="contactEmail" type="email" defaultValue={s.contactEmail} className="input" /></Field>
              <div className="grid grid-cols-[1fr_6.5rem] gap-3"><Field label="Agreed or asked price"><input name="price" inputMode="decimal" defaultValue={s.priceMinor != null ? fromMinor(s.priceMinor, s.currency) : ""} className="input" /></Field><Field label="Currency"><Select name="currency" value={s.currency} options={CURRENCIES} /></Field></div><Field label="Next step on"><input name="nextStepOn" type="date" defaultValue={s.nextStepOn ?? ""} className="input" /></Field>
              <Field label="Sponsored video" className="sm:col-span-2" hint="From Agreed onwards, the checklist requires the paid promotion setting on this video"><select name="itemId" defaultValue={s.itemId ?? ""} className="input"><option value="">Not chosen</option>{items.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}</select></Field>
              <Field label="Deliverables" className="sm:col-span-2"><textarea name="deliverables" defaultValue={s.deliverables} className="input" placeholder="60-second mention, link in the description" /></Field>
              <Field label="Message to send" className="sm:col-span-2"><textarea name="outreach" defaultValue={s.outreach} className="input !min-h-40" /></Field>
              <fieldset className="sm:col-span-2"><legend className="mb-2 text-sm font-medium">Campaign results, as reported</legend><div className="grid grid-cols-3 gap-3"><Field label="Views"><input name="views" type="number" min={0} defaultValue={s.campaign.views} className="input" /></Field><Field label="Clicks"><input name="clicks" type="number" min={0} defaultValue={s.campaign.clicks} className="input" /></Field><Field label="Sales"><input name="conversions" type="number" min={0} defaultValue={s.campaign.conversions} className="input" /></Field></div><Field label="Notes" className="mt-3"><input name="note" defaultValue={s.campaign.note} className="input" /></Field></fieldset>
              <button className="btn btn-primary justify-self-start">Save sponsor</button></div></ActionForm>
          </Panel>
          <div className="flex flex-col gap-6">
            <Panel title="Research and first message" note="Facts come with their sources. You check, edit and send."><div className="flex flex-wrap gap-2"><ActionButton action={researchSponsorAction} fields={{ id: s.id }}>Research {s.brand}</ActionButton>{s.outreach && <><CopyButton text={s.outreach} label="Copy message" />{s.contactEmail && <a className="btn" href={`mailto:${s.contactEmail}?subject=${encodeURIComponent(`${channel.name} and ${s.brand}`)}&body=${encodeURIComponent(s.outreach)}`}>Open in your email</a>}</>}</div>{s.research && <p className="mt-4 text-sm whitespace-pre-wrap">{s.research}</p>}{s.researchSources.length > 0 && <ul className="mt-3 text-sm">{s.researchSources.map((x) => <li key={x.url} className="truncate"><a className="link" href={x.url} target="_blank" rel="noreferrer">{x.title}</a></li>)}</ul>}</Panel>
            <Panel title="What could you ask?">{est ? <><div className="font-display text-2xl font-semibold">${est.low.toLocaleString("en")} to ${est.high.toLocaleString("en")}</div><div className="mt-1 flex items-center gap-2"><Source p={est.provenance === "simulated" ? "simulated" : "estimate"} /></div><p className="mt-2 text-sm text-muted">Your median of {est.views.toLocaleString("en")} views over {est.videos} long videos, at ${est.cpm[0]} to ${est.cpm[1]} per thousand. That range is an assumption you can change in Settings, not a market price.</p></> : <p className="text-sm text-muted">Needs at least three long-form videos with views in the last 90 days.</p>}</Panel>
            <Panel title="Before you agree"><ul className="flex list-disc flex-col gap-1 pl-5 text-sm marker:text-muted"><li>Turn on paid promotion for the video, and say it in the video too.</li><li>Agree in writing on deliverables, dates, payment and usage rights.</li><li>Never promise views or sales.</li></ul>{s.stage === "agreed" && !s.itemId && <p className="mt-3"><Tag tone="warn">Choose the sponsored video</Tag></p>}</Panel>
          </div>
        </div></>}
    </>
  );
}
