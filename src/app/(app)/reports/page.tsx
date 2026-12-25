import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/client";
import { PrintButton } from "@/components/print-button";
import { ReportView } from "@/components/report";
import { Empty, Header, Panel, Source } from "@/components/ui";
import { pageContext } from "@/lib/channel";
import { showDay } from "@/lib/format";
import { listReports } from "@/services/reports";
import { runWorkflowAction } from "../../actions";

export const metadata: Metadata = { title: "Reports" };
export default async function Reports({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { channel } = await pageContext(), [list, { id }] = await Promise.all([listReports(channel.id), searchParams]), r = list.find((x) => x.id === id) ?? list[0];
  return (
    <>
      <Header title="Reports" actions={<div className="no-print flex flex-wrap gap-2"><ActionButton action={runWorkflowAction} fields={{ type: "report.weekly" }} className="btn btn-primary">Weekly report</ActionButton><ActionButton action={runWorkflowAction} fields={{ type: "report.monthly" }}>Monthly report</ActionButton></div>}>Written from your own figures. Schedule them under Automation.</Header>
      {r ? <div className="grid items-start gap-6 lg:grid-cols-[17rem_1fr]"><nav aria-label="Reports" className="no-print panel p-2"><ul>{list.map((x) => <li key={x.id}><Link href={`/reports?id=${x.id}`} aria-current={x.id === r.id ? "page" : undefined} className={`block rounded-md px-3 py-2 text-sm hover:bg-raised ${x.id === r.id ? "bg-raised font-medium" : ""}`}>{x.title}<div className="flex gap-2 text-xs font-normal text-muted">{showDay(x.createdAt)}<Source p={x.provenance} /></div></Link></li>)}</ul></nav>
        <Panel title={r.title} note={<Source p={r.provenance} />} actions={<><PrintButton /><a className="btn no-print" href={`/api/report/${r.id}`}>Download CSV</a></>}><ReportView body={r.body} /></Panel></div> : <Empty title="No reports yet">Create a weekly report when you have some results, or research competitors for a gap report.</Empty>}
    </>
  );
}
