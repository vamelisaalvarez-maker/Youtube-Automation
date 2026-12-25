"use client";
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <div className="panel mx-auto mt-10 max-w-lg p-6"><h1>This page couldn&apos;t load</h1><p className="mt-2 text-muted">Your data is safe. Try again, and if it keeps happening look for this reference in the server log: {error.digest ?? "none"}</p><button className="btn btn-primary mt-4" onClick={reset}>Try again</button></div>;
}
