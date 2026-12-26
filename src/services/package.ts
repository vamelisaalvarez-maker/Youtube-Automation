import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { sha256 } from "@/lib/crypto";
import { env } from "@/lib/env";
import { clock } from "@/lib/format";
import type { VideoInsert } from "@/providers/youtube";
import { getChannel, getItem } from "./channels";
import { getMetadata } from "./seo";
import { isScriptApproved, latestScript } from "./scripts";

export const affiliateUrl = (slug: string, itemId?: string) => `${env().APP_URL}/go/${slug}${itemId ? `?v=${itemId}` : ""}`;
export const AFFILIATE_DISCLOSURE = "Some links below are affiliate links. If you buy through them, I may earn a commission at no extra cost to you.";

export function composeDescription(p: { body: string; chapters: { at: number; title: string }[]; links: { product: string; url: string }[]; attributions: string[]; sources: { title: string; url: string }[]; hashtags: string[] }) {
  const parts = [p.body.trim()];
  if (p.links.length) parts.push([AFFILIATE_DISCLOSURE, ...p.links.map((l) => `${l.product}: ${l.url}`)].join("\n"));
  if (p.chapters.length) parts.push(p.chapters.map((c) => `${clock(c.at)} ${c.title}`).join("\n"));
  if (p.sources.length) parts.push(["Sources", ...p.sources.map((s) => `${s.title}: ${s.url}`)].join("\n"));
  if (p.attributions.length) parts.push(["Credits", ...p.attributions].join("\n"));
  if (p.hashtags.length) parts.push(p.hashtags.join(" "));
  // YouTube rejects angle brackets in descriptions.
  return parts.filter(Boolean).join("\n\n").replace(/</g, "‹").replace(/>/g, "›");
}

/** Everything that would be published, gathered in one place, with a hash that changes when any of it does. */
export async function loadPackage(channelId: string, itemId: string) {
  const [channel, item, script, meta] = await Promise.all([getChannel(channelId), getItem(channelId, itemId), latestScript(itemId), getMetadata(itemId)]);
  const [[render], [thumbnail], links, sponsors] = await Promise.all([
    db.select().from(schema.renders).where(and(eq(schema.renders.itemId, itemId), eq(schema.renders.quality, "final"), isNull(schema.renders.scene), eq(schema.renders.status, "ready"))).orderBy(desc(schema.renders.createdAt)).limit(1),
    db.select().from(schema.thumbnails).where(and(eq(schema.thumbnails.itemId, itemId), eq(schema.thumbnails.selected, true))).limit(1),
    db.select({ l: schema.affiliateLinks }).from(schema.itemAffiliates).innerJoin(schema.affiliateLinks, eq(schema.affiliateLinks.id, schema.itemAffiliates.linkId)).where(and(eq(schema.itemAffiliates.itemId, itemId), eq(schema.affiliateLinks.active, true))).orderBy(schema.affiliateLinks.slug),
    db.select().from(schema.sponsors).where(eq(schema.sponsors.itemId, itemId)),
  ]);
  const usedIds = [...new Set([...(render?.usedAssetIds ?? []), ...(thumbnail?.concept.assetId ? [thumbnail.concept.assetId] : [])])];
  const assets = usedIds.length ? await db.select().from(schema.assets).where(inArray(schema.assets.id, usedIds)) : [];
  const affiliates = links.map((x) => x.l);
  const description = composeDescription({
    body: meta?.description ?? "", chapters: render?.chapters ?? [], links: affiliates.map((l) => ({ product: l.product, url: affiliateUrl(l.slug, itemId) })),
    attributions: assets.filter((a) => a.attribution).map((a) => a.attribution).sort(), sources: script?.content.sources ?? [], hashtags: meta?.hashtags ?? [],
  });
  const disclosures = { containsSyntheticMedia: meta?.containsSyntheticMedia ?? false, hasPaidPromotion: meta?.hasPaidPromotion ?? false, madeForKids: meta?.madeForKids ?? false };
  const title = (meta?.title ?? "").trim();
  const hash = sha256(JSON.stringify([title, description, meta?.tags ?? [], meta?.categoryId, disclosures, render?.sha256, thumbnail?.sha256]));
  const insert = (visibility: VideoInsert["visibility"], publishAt: Date | null): VideoInsert => ({ title, description, tags: meta?.tags ?? [], categoryId: meta?.categoryId ?? "27", language: channel.language, visibility, publishAt, ...disclosures });
  return { channel, item, script, scriptApproved: await isScriptApproved(itemId, script), meta, render: render ?? null, thumbnail: thumbnail ?? null, affiliates, sponsors, assets, usedIds, title, description, disclosures, hash, insert };
}
export type Package = Awaited<ReturnType<typeof loadPackage>>;
