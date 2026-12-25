import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton, ActionForm } from "@/components/client";
import { Field, Header, Meter, Panel, Select, Tag } from "@/components/ui";
import { pageContext } from "@/lib/channel";
import { isoDay, showDay } from "@/lib/format";
import { PHASE_NAMES, launchTasks } from "@/services/launch";
import { moveTaskAction, startLaunchAction, toggleTaskAction } from "../../actions";

export const metadata: Metadata = { title: "30-day launch plan" };
export default async function Launch() {
  const { channel } = await pageContext(), tasks = await launchTasks(channel.id), today = isoDay(new Date()), done = tasks.filter((t) => t.doneAt).length, left = tasks.filter((t) => !t.doneAt).reduce((n, t) => n + t.hours, 0);
  const form = <ActionForm action={startLaunchAction} confirm={tasks.length ? "This replaces the current plan and its ticks. Continue?" : undefined} className="grid gap-4 sm:grid-cols-2"><Field label="Start on"><input type="date" name="start" defaultValue={today} required className="input" /></Field><Field label="Hours you have each week"><input type="number" name="hoursPerWeek" min={2} max={80} defaultValue={10} className="input" /></Field><Field label="Hours one video takes you" hint="Beginners often need 6 to 12"><input type="number" name="hoursPerVideo" min={1} max={60} defaultValue={8} className="input" /></Field><Field label="Budget"><Select name="budget" options={{ low: "Low: free tools", medium: "Medium: some paid tools", high: "High: help and equipment" }} /></Field><button className="btn btn-primary justify-self-start">Make the plan</button></ActionForm>;
  return (
    <>
      <Header title="30-day launch plan">A realistic first month, sized to your time. It builds habits and a small library, and doesn&apos;t guarantee views or income.</Header>
      {!tasks.length ? <Panel title="Fit it to your life" className="max-w-2xl">{form}</Panel> : <>
        <Panel className="mb-6"><div className="mb-2 flex justify-between text-sm"><span>{done} of {tasks.length} done</span><span className="text-muted">About {Math.round(left)} hours left</span></div><Meter pct={(done / tasks.length) * 100} label="Launch progress" /></Panel>
        <ol className="flex flex-col gap-6">{PHASE_NAMES.map((ph) => { const list = tasks.filter((t) => t.phase === ph); return list.length ? <li key={ph}><Panel title={ph} note={`${showDay(list[0].dueOn)} to ${showDay(list.at(-1)!.dueOn)}`}><ul className="divide-y divide-line">{list.map((t) => <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5"><div className="min-w-0 flex-1 basis-64"><div className={t.doneAt ? "text-muted line-through" : "font-medium"}>{t.href ? <Link href={t.href} className="hover:underline">{t.title}</Link> : t.title}</div><div className="text-sm text-muted">{t.detail} {t.hours} h</div></div>{!t.doneAt && t.dueOn < today && <Tag tone="warn">Overdue</Tag>}<ActionForm action={moveTaskAction} className="flex gap-2"><input type="hidden" name="id" value={t.id} /><input type="date" name="dueOn" aria-label={`Due date of ${t.title}`} defaultValue={t.dueOn} className="input !w-38" /><button className="btn btn-quiet">Move</button></ActionForm><ActionButton action={toggleTaskAction} fields={{ id: t.id, done: String(!t.doneAt) }}>{t.doneAt ? "Reopen" : "Done"}</ActionButton></li>)}</ul></Panel></li> : null; })}</ol>
        <details className="panel mt-6 p-5"><summary className="font-display font-semibold">Make a different plan</summary><div className="mt-4">{form}</div></details></>}
    </>
  );
}
