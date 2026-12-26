import Link from "next/link";
import type { ItemStatus, Provenance } from "@/db/schema";
import { ITEM_STATUSES } from "@/db/schema";

export const PROVENANCE: Record<Provenance, { label: string; lamp: string; text: string; tip: string }> = {
  live: { label: "Live", lamp: "bg-live", text: "text-live", tip: "Read from the real service or checked against real sources" },
  estimate: { label: "Estimate", lamp: "bg-info", text: "text-info", tip: "An AI draft or a judgement. Check it before relying on it" },
  simulated: { label: "Simulated", lamp: "lamp-sim", text: "text-sim", tip: "Made up from a template because no provider is connected. Not real data" },
  manual: { label: "Entered by you", lamp: "bg-ink", text: "text-ink", tip: "Typed in or imported by a person" },
};
export function Source({ p, children }: { p: Provenance | null | undefined; children?: React.ReactNode }) {
  if (!p) return null;
  const x = PROVENANCE[p];
  return <span title={x.tip} className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium ${x.text}`}><span className={`lamp ${x.lamp}`} />{children ?? x.label}</span>;
}
export const STATUS_LABEL: Record<ItemStatus, string> = {
  idea: "Idea", researching: "Researching", script_draft: "Script draft", script_approved: "Script approved", production: "Production", video_ready: "Video ready",
  awaiting_review: "Awaiting review", approved: "Approved for publishing", scheduled: "Scheduled", published: "Published", performance_review: "Performance review",
};
const STATUS_TONE: Partial<Record<ItemStatus, string>> = { awaiting_review: "border-accent text-accent", approved: "border-live text-live", scheduled: "border-info text-info", published: "border-live text-live" };
export const Status = ({ s }: { s: ItemStatus }) => <span className={`inline-block rounded-full border px-2 py-px text-xs font-medium whitespace-nowrap ${STATUS_TONE[s] ?? "border-line text-muted"}`}>{STATUS_LABEL[s]}</span>;
export const Tag = ({ children, tone = "" }: { children: React.ReactNode; tone?: "" | "warn" | "bad" | "ok" }) => <span className={`inline-block rounded px-1.5 py-px text-xs whitespace-nowrap ${tone === "warn" ? "bg-warn/15 text-warn" : tone === "bad" ? "bg-bad/15 text-bad" : tone === "ok" ? "bg-live/15 text-live" : "bg-raised text-muted"}`}>{children}</span>;

export function Header({ title, children, actions }: { title: string; children?: React.ReactNode; actions?: React.ReactNode }) {
  return <div className="mb-6 flex flex-wrap items-end justify-between gap-4"><div className="min-w-0"><h1>{title}</h1>{children && <p className="mt-1.5 text-muted">{children}</p>}</div>{actions && <div className="flex flex-wrap items-start gap-2">{actions}</div>}</div>;
}
export function Panel({ title, note, actions, children, className = "", id }: { title?: string; note?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={`panel min-w-0 p-4 sm:p-5 ${className}`}>
      {(title || actions) && <div className="mb-3.5 flex flex-wrap items-start justify-between gap-x-4 gap-y-2"><div className="min-w-0">{title && <h2>{title}</h2>}{note && <p className="mt-0.5 text-sm text-muted">{note}</p>}</div>{actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}</div>}
      {children}
    </section>
  );
}
export function Field({ label, hint, children, id, className = "" }: { label: string; hint?: React.ReactNode; children: React.ReactNode; id?: string; className?: string }) {
  const L = id ? "div" : "label";
  return <L className={`block min-w-0 ${className}`}>{id ? <label htmlFor={id} className="mb-1 block text-sm font-medium">{label}</label> : <span className="mb-1 block text-sm font-medium">{label}</span>}{children}{hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}</L>;
}
export const Check = ({ name, label, on, value, hint }: { name: string; label: React.ReactNode; on?: boolean; value?: string; hint?: React.ReactNode }) => <label className="flex items-start gap-2.5 py-1 text-sm"><input type="checkbox" name={name} defaultChecked={on} value={value} className="mt-0.5" /><span>{label}{hint && <span className="block text-xs text-muted">{hint}</span>}</span></label>;
export const Select = ({ name, options, value, required, label }: { name: string; options: Record<string, string> | readonly string[]; value?: string; required?: boolean; label?: string }) => (
  <select name={name} defaultValue={value} required={required} aria-label={label} className="input">{(Array.isArray(options) ? options.map((o) => [o, o]) : Object.entries(options)).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
);
export function Empty({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return <div className="rounded-lg border border-dashed border-line px-5 py-8 text-center"><h3>{title}</h3>{children && <p className="mx-auto mt-1 text-sm text-muted">{children}</p>}{action && <div className="mt-4 flex justify-center gap-2">{action}</div>}</div>;
}
export function Stat({ label, value, note, p }: { label: string; value: React.ReactNode; note?: React.ReactNode; p?: Provenance | null }) {
  return <div className="min-w-0"><div className="text-sm text-muted">{label}</div><div className="mt-0.5 font-display text-2xl font-semibold">{value}</div><div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">{note}{p && <Source p={p} />}</div></div>;
}
export function Meter({ pct, label, tone = "bg-accent" }: { pct: number; label: string; tone?: string }) {
  const n = Math.max(0, Math.min(100, pct));
  return <div role="meter" aria-label={label} aria-valuenow={Math.round(n)} aria-valuemin={0} aria-valuemax={100} className="h-1.5 w-full overflow-hidden rounded-full bg-raised"><div className={`h-full rounded-full ${tone}`} style={{ width: `${n}%` }} /></div>;
}
export const Scroll = ({ children }: { children: React.ReactNode }) => <div className="relative -mx-4 overflow-x-auto px-4 sm:-mx-5 sm:px-5" tabIndex={0} role="group" aria-label="Table, scrolls sideways">{children}</div>;
export const Notice = ({ tone = "info", title, children }: { tone?: "info" | "warn" | "bad" | "sim"; title?: string; children?: React.ReactNode }) => (
  <div className={`mb-5 rounded-lg border px-4 py-3 text-sm ${{ info: "border-info/40 bg-info/8", warn: "border-warn/45 bg-warn/8", bad: "border-bad/45 bg-bad/8", sim: "border-sim/45 bg-sim/8" }[tone]}`}>{title && <div className="font-semibold">{title}</div>}<div className="text-ink/85">{children}</div></div>
);
export function Tabs({ items, active }: { items: { href: string; label: string; id: string }[]; active: string }) {
  return <nav aria-label="Views" className="flex flex-wrap gap-1 rounded-lg bg-raised p-1">{items.map((t) => <Link key={t.id} href={t.href} scroll={false} aria-current={t.id === active ? "page" : undefined} className={`rounded-md px-3 py-1 text-sm font-medium ${t.id === active ? "bg-ink text-base" : "text-muted hover:text-ink"}`} style={t.id === active ? { color: "var(--color-base)" } : undefined}>{t.label}</Link>)}</nav>;
}

const STEPS = [
  { href: "/scripts", label: "Script", from: "script_approved" }, { href: "/studio", label: "Storyboard", from: null }, { href: "/production", label: "Video", from: "video_ready" }, { href: "/thumbnails", label: "Thumbnail", from: null },
  { href: "/seo", label: "Title and description", from: null }, { href: "/publishing", label: "Review and publish", from: "published" },
] as const;
/** The signal path: which video you're on, and where it stands. */
export function Pipeline({ items, current, page, done }: { items: { id: string; title: string; status: ItemStatus }[]; current: { id: string; title: string; status: ItemStatus }; page: string; done?: { thumbnail?: boolean; seo?: boolean; storyboard?: boolean } }) {
  const at = ITEM_STATUSES.indexOf(current.status);
  return (
    <div className="panel mb-6 p-3 sm:p-4">
      <form action={page} className="flex flex-wrap items-center gap-2">
        <label htmlFor="pick" className="text-sm text-muted">Working on</label>
        <select id="pick" name="item" defaultValue={current.id} key={current.id} className="input min-w-0 basis-full sm:max-w-xl sm:flex-1 sm:basis-0">{items.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}</select>
        <button className="btn">Open</button><Status s={current.status} />
      </form>
      <nav aria-label="Production steps" className="mt-3 grid grid-cols-3 gap-x-1 gap-y-2 sm:grid-cols-6">
        {STEPS.map((s) => {
          const ok = s.from ? at >= ITEM_STATUSES.indexOf(s.from) : s.href === "/seo" ? done?.seo : s.href === "/studio" ? done?.storyboard : done?.thumbnail, here = s.href === page;
          return <Link key={s.href} href={`${s.href}?item=${current.id}`} aria-current={here ? "step" : undefined} className={`group border-t-[3px] pt-1.5 text-xs sm:text-sm ${here ? "border-accent font-semibold text-ink" : ok ? "border-live text-muted hover:text-ink" : "border-line text-muted hover:text-ink"}`}>{s.label}{ok && <span className="sr-only"> (done)</span>}</Link>;
        })}
      </nav>
    </div>
  );
}
