import { and, desc, eq, inArray, ne } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { pageContext } from "@/lib/channel";
import { latestScript } from "@/services/scripts";
import { storyboardApproval } from "@/services/studio/scenes";
import { Empty, Header, Pipeline } from "./ui";

/** Picks the video for the production pages: the one in the address, or the one touched last. */
export async function pickItem(page: string, wanted: string | undefined, studioView?: string) {
  const { channel, user } = await pageContext(), i = schema.items;
  const items = await db.select().from(i).where(and(eq(i.channelId, channel.id), ne(i.status, "idea"))).orderBy(desc(i.updatedAt), i.id).limit(200);
  // A link from an unapproved idea still opens it.
  const direct = wanted && !items.some((x) => x.id === wanted) && /^[0-9a-f-]{36}$/.test(wanted) ? (await db.select().from(i).where(and(eq(i.id, wanted), eq(i.channelId, channel.id))))[0] : undefined;
  const all = direct ? [direct, ...items] : items;
  const item = all.find((x) => x.id === wanted);
  // Pin the choice in the address, so background work on another video can't switch the page under you.
  if (!item && all[0]) {
    // The studio has nothing to show without a script, so it prefers a video that has one.
    const scripted = page === "/studio" ? new Set((await db.selectDistinct({ id: schema.scripts.itemId }).from(schema.scripts).where(inArray(schema.scripts.itemId, all.map((x) => x.id)))).map((x) => x.id)) : null;
    redirect(`${page}?item=${(all.find((x) => scripted?.has(x.id)) ?? all[0]).id}${studioView ? `&view=${encodeURIComponent(studioView)}` : ""}`);
  }
  return { channel, user, items: all, item };
}
type Picked = Awaited<ReturnType<typeof pickItem>>;
export async function PipelinePage({ picked, page, title, intro, children }: { picked: Picked; page: string; title: string; intro: string; children: React.ReactNode }) {
  const { item, items } = picked;
  const [[thumb], [meta], board] = item ? await Promise.all([db.select({ id: schema.thumbnails.id }).from(schema.thumbnails).where(and(eq(schema.thumbnails.itemId, item.id), eq(schema.thumbnails.selected, true))), db.select({ id: schema.metadata.itemId }).from(schema.metadata).where(eq(schema.metadata.itemId, item.id)), latestScript(item.id).then((s) => (s ? storyboardApproval(item.id, s.content) : null))]) : [[], [], null];
  return <><Header title={title}>{intro}</Header>{item ? <><Pipeline items={items} current={item} page={page} done={{ thumbnail: !!thumb, seo: !!meta, storyboard: !!board }} />{children}</> : <Empty title="No approved ideas yet" action={<Link href="/ideas" className="btn btn-primary">Go to content ideas</Link>}>Approve an idea and it appears here.</Empty>}</>;
}
