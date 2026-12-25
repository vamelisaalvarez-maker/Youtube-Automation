import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { allow } from "@/lib/rate-limit";

/** Public short link. Counts a click without storing anything about the visitor. */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const a = schema.affiliateLinks, [l] = await db.select().from(a).where(and(eq(a.slug, (await params).slug.slice(0, 80)), eq(a.active, true)));
  if (!l || !/^https?:\/\//i.test(l.url)) return new Response("This link is no longer active.", { status: 404 });
  const bot = /bot|crawl|spider|preview|facebookexternalhit|slurp/i.test(req.headers.get("user-agent") ?? "");
  if (!bot && (await allow(`click:${l.id}`, 300, 60))) {
    const v = z.uuid().safeParse(new URL(req.url).searchParams.get("v"));
    const [item] = v.success ? await db.select({ id: schema.items.id }).from(schema.items).where(and(eq(schema.items.id, v.data), eq(schema.items.channelId, l.channelId))) : [];
    await db.insert(schema.affiliateClicks).values({ linkId: l.id, itemId: item?.id ?? null });
  }
  return new Response(null, { status: 302, headers: { location: l.url, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}
