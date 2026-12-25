"use client";
import { CircleAlert, CircleCheck, LoaderCircle, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, startTransition, useActionState, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ActionState } from "@/lib/action";

export type JobView = { id: string; type: string; name: string; status: "queued" | "running" | "succeeded" | "failed" | "cancelled"; progress: string; result: string | null; error: string | null; itemTitle: string | null };
type Jobs = { channelId: string; jobs: JobView[]; workerOnline: boolean | null; watch: (id: string) => void; announce: (text: string) => void };
const Ctx = createContext<Jobs>({ channelId: "", jobs: [], workerOnline: null, watch: () => {}, announce: () => {} });
export const useJobs = () => useContext(Ctx);
const open = (j: JobView) => j.status === "queued" || j.status === "running";

/** Polls quickly while work is running, slowly otherwise, and refreshes the page when a job ends. */
export function JobsProvider({ channelId, children }: { channelId: string; children: React.ReactNode }) {
  const router = useRouter();
  const [jobs, setJobs] = useState<JobView[]>([]);
  const [workerOnline, setOnline] = useState<boolean | null>(null);
  const [toasts, setToasts] = useState<JobView[]>([]);
  const [kick, setKick] = useState(0);
  const active = useRef(new Set<string>());
  const watch = useCallback((id: string) => { active.current.add(id); setKick((k) => k + 1); }, []);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>, stopped = false;
    const poll = async () => {
      try {
        const asked = new Set(active.current);
        const res = await fetch(`/api/jobs?channel=${channelId}&ids=${[...asked].join(",")}`, { cache: "no-store" });
        if (res.status === 401) { router.push("/login"); return; }
        if (!res.ok) throw new Error();
        const data = (await res.json()) as { jobs: JobView[]; workerOnline: boolean };
        if (stopped) return;
        const ended = data.jobs.filter((j) => !open(j) && asked.has(j.id));
        // A job that disappeared, for example with its deleted video, must not leave its form waiting.
        const gone = [...asked].filter((id) => !data.jobs.some((j) => j.id === id)).map((id): JobView => ({ id, type: "", name: "", status: "cancelled", progress: "", result: null, error: null, itemTitle: null }));
        for (const id of asked) active.current.delete(id);
        for (const j of data.jobs) if (open(j)) active.current.add(j.id);
        const now = [...data.jobs, ...gone], ids = new Set(now.map((j) => j.id));
        setJobs((old) => [...now, ...old.filter((j) => !open(j) && !ids.has(j.id))].slice(0, 100)); setOnline(data.workerOnline);
        if (ended.length) { setToasts((t) => [...ended, ...t].slice(0, 4)); router.refresh(); }
      } catch { /* The next poll tries again. */ }
      if (!stopped) timer = setTimeout(poll, active.current.size ? 1500 : 15_000);
    };
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [channelId, router, kick]);
  const announce = useCallback((text: string) => setToasts((t) => [{ id: crypto.randomUUID(), type: "", name: text, status: "succeeded" as const, progress: "", result: "", error: null, itemTitle: null }, ...t].slice(0, 4)), []);
  const value = useMemo(() => ({ channelId, jobs, workerOnline, watch, announce }), [channelId, jobs, workerOnline, watch, announce]);
  return (
    <Ctx value={value}>
      {children}
      <div aria-live="polite" className="fixed right-3 bottom-3 z-50 flex w-[min(24rem,calc(100vw-1.5rem))] flex-col gap-2">
        {toasts.map((t) => <Toast key={t.id} job={t} close={() => setToasts((x) => x.filter((y) => y.id !== t.id))} />)}
      </div>
    </Ctx>
  );
}
function Toast({ job, close }: { job: JobView; close: () => void }) {
  const bad = job.status === "failed", ref = useRef(close);
  useEffect(() => { ref.current = close; });
  useEffect(() => { if (bad) return; const t = setTimeout(() => ref.current(), 8000); return () => clearTimeout(t); }, [bad]);
  return (
    <div className="bg-raised flex items-start gap-2.5 rounded-lg border border-line p-3 text-sm shadow-xl">
      {bad ? <CircleAlert className="mt-0.5 size-4 flex-none text-bad" /> : <CircleCheck className="mt-0.5 size-4 flex-none text-live" />}
      <div className="min-w-0 flex-1"><div className="font-semibold">{job.name} {job.type && (bad ? "failed" : "finished")}</div><div className="break-words text-muted">{bad ? job.error : job.result}</div></div>
      <button type="button" onClick={close} aria-label="Dismiss" className="text-muted hover:text-ink"><X className="size-4" /></button>
    </div>
  );
}

type Act = (prev: ActionState, fd: FormData) => Promise<ActionState>;
/** Keeps what was typed when the server refuses it, and follows the background job it started. */
export function ActionForm({ action, children, className, confirm, reset, onDone, toast }: { action: Act; children: React.ReactNode; className?: string; confirm?: string; reset?: boolean; onDone?: () => void; toast?: boolean }) {
  const { channelId, jobs, watch, announce } = useJobs();
  // Reported from inside the action, because saving can replace this form before an effect would run.
  const [state, dispatch, pending] = useActionState(async (prev: ActionState, fd: FormData) => {
    const r = await action(prev, fd);
    if (r?.jobId) watch(r.jobId);
    if (toast && r?.ok) announce(r.message);
    return r;
  }, null);
  const form = useRef<HTMLFormElement>(null), done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  useEffect(() => { if (!state?.ok) return; if (reset) form.current?.reset(); done.current?.(); }, [state, reset]);
  const job = state?.jobId ? jobs.find((j) => j.id === state.jobId) : undefined;
  const waiting = !!state?.jobId && (!job || job.status === "queued" || job.status === "running");
  return (
    <form ref={form} className={className} aria-busy={pending || waiting} onSubmit={(e) => {
      e.preventDefault();
      const sub = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
      const ask = sub?.dataset.confirm ?? confirm;
      if (ask && !window.confirm(ask)) return;
      const fd = new FormData(e.currentTarget, sub);
      startTransition(() => dispatch(fd));
    }}>
      <input type="hidden" name="$channel" value={channelId} />
      <fieldset disabled={pending} className="contents">{children}</fieldset>
      <div role="status" className="basis-full empty:hidden">
        {pending ? null : waiting ? <Note tone="wait">{job?.progress || (job?.status === "running" ? "Working on it" : "Waiting for the worker to start")}</Note>
          : job?.status === "failed" ? <Note tone="bad">{job.error}</Note>
          : job?.status === "succeeded" ? <Note tone="ok">{job.result}</Note>
          : job?.status === "cancelled" ? <Note tone="bad">Cancelled</Note>
          : state ? <Note tone={state.ok ? "ok" : "bad"}>{state.message}</Note> : null}
      </div>
    </form>
  );
}
function Note({ tone, children }: { tone: "ok" | "bad" | "wait"; children: React.ReactNode }) {
  const Icon = tone === "ok" ? CircleCheck : tone === "bad" ? CircleAlert : LoaderCircle;
  return <p className={`mt-2 flex items-start gap-2 text-sm ${tone === "bad" ? "text-bad" : tone === "ok" ? "text-live" : "text-info"}`}><Icon className={`mt-0.5 size-4 flex-none ${tone === "wait" ? "spin" : ""}`} /><span className="min-w-0 break-words">{children}</span></p>;
}
/** A one-button form for actions that only need ids. */
export function ActionButton({ action, fields, children, className = "btn", confirm, title, disabled }: { action: Act; fields?: Record<string, string>; children: React.ReactNode; className?: string; confirm?: string; title?: string; disabled?: boolean }) {
  return (
    <ActionForm action={action} confirm={confirm} className="min-w-0">
      {Object.entries(fields ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <button className={className} title={title} disabled={disabled}>{children}</button>
    </ActionForm>
  );
}
export function Dialog({ label, title, children, className = "btn", wide }: { label: React.ReactNode; title: string; children: React.ReactNode; className?: string; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [shown, setShown] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => { setShown(true); ref.current?.showModal(); }}>{label}</button>
      <dialog ref={ref} aria-label={title} onClose={() => setShown(false)} onClick={(e) => { if (e.target === ref.current) ref.current.close(); }} className={`glass max-h-[88dvh] w-[min(${wide ? "60rem" : "34rem"},calc(100vw-1.5rem))] overflow-auto rounded-xl border border-line p-0 text-ink shadow-2xl`} style={{ width: `min(${wide ? "60rem" : "34rem"}, calc(100vw - 1.5rem))` }}>
        <div className="p-5"><div className="mb-4 flex items-start justify-between gap-4"><h2>{title}</h2><button type="button" className="btn-quiet rounded p-1" aria-label="Close" onClick={() => ref.current?.close()}><X className="size-5" /></button></div>{shown && children}</div>
      </dialog>
    </>
  );
}
/** Shows and submits a moment in the viewer's own time zone. The server receives UTC. */
export function DateTimeInput({ name, id, required }: { name: string; id: string; required?: boolean }) {
  const [v, set] = useState("");
  const d = v ? new Date(v) : null;
  return <><input id={id} type="datetime-local" className="input" value={v} required={required} onChange={(e) => set(e.target.value)} /><input type="hidden" name={name} value={d && !isNaN(+d) ? d.toISOString() : ""} /><span className="mt-1 block text-xs text-muted" suppressHydrationWarning>Your time zone: {Intl.DateTimeFormat().resolvedOptions().timeZone}</span></>;
}
export function LocalTime({ at }: { at: string }) {
  const [text, set] = useState("");
  // The server doesn't know the viewer's time zone, so the text is filled in after loading.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => set(new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(at))), [at]);
  return <time dateTime={at}>{text || at.slice(0, 16).replace("T", " ") + " UTC"}</time>;
}
export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [state, set] = useState("");
  return <button type="button" className="btn" onClick={async () => { try { await navigator.clipboard.writeText(text); set("Copied"); } catch { set("Select and copy by hand"); } setTimeout(() => set(""), 2500); }}>{state || label}</button>;
}
