"use client";
import { Activity, BadgeDollarSign, CalendarDays, ChartNoAxesColumn, Clapperboard, FileText, Film, Handshake, Image as ImageIcon, LayoutDashboard, Lightbulb, Link2, LoaderCircle, Menu, Rocket, ScrollText, Search, Send, Settings, Target, Telescope, Workflow, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useJobs } from "./client";

const NAV = [
  { group: "", links: [["/", "Overview", LayoutDashboard], ["/launch", "30-day launch", Rocket]] },
  { group: "Plan", links: [["/niches", "Niche research", Telescope], ["/competitors", "Competitors", Target], ["/ideas", "Content ideas", Lightbulb], ["/calendar", "Content calendar", CalendarDays]] },
  { group: "Make", links: [["/scripts", "AI scriptwriter", ScrollText], ["/studio", "Cinematic studio", Film], ["/production", "Video production", Clapperboard], ["/thumbnails", "Thumbnail studio", ImageIcon], ["/seo", "SEO optimizer", Search]] },
  { group: "Publish", links: [["/publishing", "Publishing manager", Send], ["/analytics", "YouTube analytics", ChartNoAxesColumn]] },
  { group: "Earn", links: [["/monetization", "Monetization", BadgeDollarSign], ["/affiliates", "Affiliate manager", Link2], ["/sponsors", "Sponsorship CRM", Handshake]] },
  { group: "Run", links: [["/automation", "Automation", Workflow], ["/reports", "Reports", FileText], ["/settings", "Settings and integrations", Settings]] },
] as const;

function Links({ onPick }: { onPick?: () => void }) {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-col gap-4 px-3 pb-6">
      {NAV.map((g) => (
        <div key={g.group}>{g.group && <div className="mb-1 px-2.5 text-xs text-muted">{g.group}</div>}
          {g.links.map(([href, label, Icon]) => { const on = href === "/" ? path === "/" : path.startsWith(href); return <Link key={href} href={href} onClick={onPick} aria-current={on ? "page" : undefined} className={`flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm ${on ? "bg-raised font-semibold text-ink shadow-[inset_3px_0_0_var(--color-accent)]" : "text-muted hover:bg-raised/60 hover:text-ink"}`}><Icon className="size-4 flex-none" aria-hidden />{label}</Link>; })}
        </div>
      ))}
    </nav>
  );
}
const Brand = () => <Link href="/" className="flex items-center gap-2 px-5 py-4 font-display text-lg font-bold" style={{ fontStretch: "118%" }}><span aria-hidden className="grid h-5 w-7 grid-cols-4 overflow-hidden rounded-sm">{["#eaf0fb", "#f06ab2", "#35c48d", "#6fb1f5"].map((c) => <i key={c} style={{ background: c }} />)}</span>Channel desk</Link>;

export function Sidebar() { return <aside className="sticky top-0 hidden h-dvh w-60 flex-none overflow-y-auto border-r border-line bg-surface lg:block"><Brand /><Links /></aside>; }
export function MobileNav() {
  const ref = useRef<HTMLDialogElement>(null);
  const [on, set] = useState(false);
  useEffect(() => { if (on) ref.current?.showModal(); else ref.current?.close(); }, [on]);
  return (
    <>
      <button type="button" className="btn btn-quiet lg:hidden" aria-label="Open menu" onClick={() => set(true)}><Menu className="size-5" /></button>
      <dialog ref={ref} aria-label="Menu" onClose={() => set(false)} onClick={(e) => { if (e.target === ref.current) set(false); }} className="m-0 h-dvh max-h-none w-72 max-w-[85vw] overflow-y-auto border-r border-line bg-surface p-0 text-ink">
        <div className="flex items-center justify-between pr-3"><Brand /><button type="button" className="btn btn-quiet" aria-label="Close menu" onClick={() => set(false)}><X className="size-5" /></button></div><Links onPick={() => set(false)} />
      </dialog>
    </>
  );
}
export function WorkerState() {
  const { jobs, workerOnline } = useJobs();
  const active = jobs.filter((j) => j.status === "running" || j.status === "queued");
  if (workerOnline === false) return <Link href="/automation#jobs" className="flex items-center gap-1.5 rounded-full border border-warn/50 bg-warn/10 px-2.5 py-1 text-xs font-medium text-warn" title="Background work waits until the worker runs. Start it with: npm run worker"><Activity className="size-3.5" />Worker offline</Link>;
  if (!active.length) return null;
  return <Link href="/automation#jobs" className="flex max-w-52 items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-xs text-muted hover:text-ink"><LoaderCircle className="spin size-3.5 flex-none text-info" /><span className="truncate">{active.length === 1 ? active[0].name : `${active.length} jobs running`}</span></Link>;
}
