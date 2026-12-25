import { and, count, desc, eq, isNull, or } from "drizzle-orm";
import { Bell, LogOut } from "lucide-react";
import Link from "next/link";
import { ActionButton, ActionForm, Dialog, JobsProvider } from "@/components/client";
import { MobileNav, Sidebar, WorkerState } from "@/components/nav";
import { db, schema } from "@/db";
import { pageContext } from "@/lib/channel";
import { showTime } from "@/lib/format";
import { markRead, signOut, switchChannel } from "../actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, channel, channels } = await pageContext();
  const n = schema.notifications, mine = and(or(eq(n.channelId, channel.id), isNull(n.channelId)));
  const [notes, [{ unread }]] = await Promise.all([db.select().from(n).where(mine).orderBy(desc(n.createdAt)).limit(20), db.select({ unread: count() }).from(n).where(and(mine, isNull(n.readAt)))]);
  return (
    <JobsProvider channelId={channel.id} key={channel.id}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-accent focus:px-3 focus:py-2 focus:text-base">Skip to content</a>
      <div className="flex min-h-dvh">
        <Sidebar />
        <div className="min-w-0 flex-1">
          <header className="glass sticky top-0 z-30 flex h-14 items-center gap-1.5 border-b border-line px-2 sm:gap-2.5 sm:px-6">
            <MobileNav />
            <Dialog className="btn btn-quiet min-w-0 !text-ink" title="Channels" label={<span className="truncate">{channel.name}</span>}>
              <div className="flex flex-col gap-1.5">
                {channels.map((c) => <ActionForm key={c.id} action={switchChannel}><input type="hidden" name="id" value={c.id} /><button className={`btn w-full !justify-start ${c.id === channel.id ? "!border-accent" : ""}`} aria-current={c.id === channel.id}>{c.name}{c.isDemo && <span className="ml-auto text-xs text-sim">Demo, simulated data</span>}</button></ActionForm>)}
                <Link href="/settings#new-channel" className="link mt-2 text-sm">Add another channel</Link>
              </div>
            </Dialog>
            <div className="ml-auto flex items-center gap-1 sm:gap-2">
              <WorkerState />
              <Dialog className="btn btn-quiet relative" title="Notifications" label={<><Bell className="size-4.5" /><span className="sr-only">Notifications</span>{unread > 0 && <span className="absolute top-0.5 right-0.5 rounded-full bg-accent px-1 text-[0.65rem] leading-4 font-bold text-[#1a1705]">{unread > 99 ? "99+" : unread}</span>}</>}>
                {notes.length ? <><ul className="divide-y divide-line">{notes.map((x) => <li key={x.id} className="py-2.5"><Link href={x.href} className={`hover:underline ${x.readAt ? "text-muted" : "font-medium"}`}>{x.title}</Link><div className="text-xs text-muted">{showTime(x.createdAt)}</div></li>)}</ul>{unread > 0 && <div className="mt-3"><ActionButton action={markRead}>Mark all as read</ActionButton></div>}</> : <p className="text-muted">Nothing yet. Finished work and reminders appear here.</p>}
              </Dialog>
              <span className="hidden text-sm text-muted md:inline">{user.name}</span>
              <form action={signOut}><button className="btn btn-quiet" title="Sign out"><LogOut className="size-4.5" /><span className="sr-only">Sign out</span></button></form>
            </div>
          </header>
          <main id="main" className="mx-auto max-w-[88rem] p-4 sm:p-6 lg:p-8">
            {channel.isDemo && <div className="mb-5 flex items-center gap-2.5 rounded-lg border border-sim/45 bg-sim/8 px-4 py-2.5 text-sm"><span className="lamp lamp-sim" />This is the demo channel. Its figures and videos are simulated, and it can&apos;t publish to YouTube.</div>}
            {children}
          </main>
        </div>
      </div>
    </JobsProvider>
  );
}
