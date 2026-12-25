"use client";
import { useActionState, startTransition } from "react";
import type { ActionState } from "@/lib/action";

/** For pages outside the app shell. Works before JavaScript loads. */
export function StandaloneForm({ action, children, submit, once }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; children: React.ReactNode; submit: string; once?: boolean }) {
  const [state, dispatch, pending] = useActionState(action, null);
  if (once && state?.ok) return <p role="status" className="rounded-lg border border-live/50 bg-live/10 p-4">{state.message}</p>;
  return (
    <form action={dispatch} onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); startTransition(() => dispatch(fd)); }} className="flex flex-col gap-4">
      {children}
      {state && !state.ok && <p role="alert" className="text-sm text-bad">{state.message}</p>}
      <button className="btn btn-primary" disabled={pending}>{pending ? "One moment" : submit}</button>
    </form>
  );
}
