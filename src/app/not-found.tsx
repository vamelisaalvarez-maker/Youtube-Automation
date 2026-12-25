import Link from "next/link";
export default function NotFound() { return <main className="mx-auto mt-24 max-w-md p-6 text-center"><h1>Page not found</h1><p className="mt-2 text-muted">The link may be old, or the item was deleted.</p><Link href="/" className="btn mt-5">Go to the overview</Link></main>; }
