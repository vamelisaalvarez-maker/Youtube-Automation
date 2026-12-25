import { and, desc, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { record } from "@/lib/activity";
import { UserError } from "@/lib/errors";
import { slugify, words } from "@/lib/format";
import { token } from "@/lib/crypto";
import { getSettings } from "@/lib/settings";
import type { JobContext } from "@/jobs/queue";
import { asData, generate, research } from "@/providers/llm";
import { channelBrief, getChannel, getItem } from "./channels";
import { channelSeries, rangeOf, totals, videoPerformance } from "./analytics";
import { LOCKED } from "./ideas";
import { median } from "@/lib/format";

const al = schema.affiliateLinks, sp = schema.sponsors;
const uniqueSlug = (s: string) => `${slugify(s).slice(0, 40)}-${token().replace(/[^a-z0-9]/gi, "").slice(0, 5).toLowerCase()}`;

// ---------- affiliates ----------
export async function saveAffiliate(channelId: string, id: string | undefined, v: { program: string; product: string; url: string; commission: string; keywords: string[]; hasUsed: boolean; active: boolean }) {
  if (id) { const r = await db.update(al).set(v).where(and(eq(al.id, id), eq(al.channelId, channelId))).returning(); if (!r.length) throw new UserError("That link no longer exists."); return; }
  await db.insert(al).values({ channelId, slug: uniqueSlug(v.product), ...v });
}
export async function listAffiliates(channelId: string, days = 30) {
  const since = new Date(Date.now() - days * 864e5), c = schema.affiliateClicks, ia = schema.itemAffiliates;
  const [links, clicks, attached] = await Promise.all([
    db.select().from(al).where(eq(al.channelId, channelId)).orderBy(desc(al.createdAt)),
    db.select({ linkId: c.linkId, itemId: c.itemId, n: sql<number>`count(*)::int` }).from(c).innerJoin(al, eq(al.id, c.linkId)).where(and(eq(al.channelId, channelId), gte(c.createdAt, since))).groupBy(c.linkId, c.itemId),
    db.select({ linkId: ia.linkId, itemId: ia.itemId, title: schema.items.title }).from(ia).innerJoin(schema.items, eq(schema.items.id, ia.itemId)).where(eq(schema.items.channelId, channelId)),
  ]);
  return links.map((l) => ({ ...l, clicks: clicks.filter((x) => x.linkId === l.id).reduce((n, x) => n + x.n, 0), items: attached.filter((a) => a.linkId === l.id).map((a) => ({ ...a, clicks: clicks.find((x) => x.linkId === l.id && x.itemId === a.itemId)?.n ?? 0 })) }));
}
/** Share of a link's keywords that the video covers. Suggestions only: the creator decides what fits. */
export function matchLinks<T extends { keywords: string[]; product: string }>(links: T[], text: string) {
  const have = new Set(words(text));
  return links.map((l) => { const terms = l.keywords.length ? l.keywords : [l.product]; const hit = terms.filter((k) => { const w = words(k); return w.length > 0 && w.every((x) => have.has(x)); }); return { link: l, hits: hit }; }).filter((m) => m.hits.length).sort((a, b) => b.hits.length - a.hits.length);
}
export async function setItemAffiliate(channelId: string, itemId: string, linkId: string, on: boolean) {
  const item = await getItem(channelId, itemId);
  if (LOCKED.includes(item.status)) throw new UserError("This video is already scheduled or published. Edit its description in YouTube Studio.");
  const [l] = await db.select().from(al).where(and(eq(al.id, linkId), eq(al.channelId, channelId)));
  if (!l) throw new UserError("That link no longer exists.");
  if (on) await db.insert(schema.itemAffiliates).values({ itemId, linkId }).onConflictDoNothing();
  else await db.delete(schema.itemAffiliates).where(and(eq(schema.itemAffiliates.itemId, itemId), eq(schema.itemAffiliates.linkId, linkId)));
}

// ---------- sponsorship ----------
export const listSponsors = (channelId: string) => db.select().from(sp).where(eq(sp.channelId, channelId)).orderBy(desc(sp.updatedAt));
export async function getSponsor(channelId: string, id: string) {
  const [s] = await db.select().from(sp).where(and(eq(sp.id, id), eq(sp.channelId, channelId)));
  if (!s) throw new UserError("That sponsor no longer exists.");
  return s;
}
/** Median recent views times a CPM range from Settings. A starting point for a conversation, not a market price. */
export async function priceEstimate(channelId: string) {
  const [vids, s] = await Promise.all([videoPerformance(channelId, rangeOf(90)), getSettings()]);
  const long = vids.filter((v) => !v.isShort && v.views > 0);
  if (long.length < 3) return null;
  const views = Math.round(median(long.map((v) => v.views)));
  return { views, videos: long.length, low: Math.round((views / 1000) * s.sponsorCpmLow), high: Math.round((views / 1000) * s.sponsorCpmHigh), cpm: [s.sponsorCpmLow, s.sponsorCpmHigh] as const, provenance: long[0].provenance };
}
export async function researchSponsor({ job, progress }: JobContext) {
  const channelId = job.channelId!, id = String(job.payload.sponsorId);
  const [channel, s, t] = await Promise.all([getChannel(channelId), getSponsor(channelId, id), channelSeries(channelId, rangeOf(90)).then(totals)]);
  await progress("Researching the brand");
  const web = await research("sponsor.research", `Research the company "${s.brand}" ${s.website} as a possible YouTube sponsor: what it sells, to whom, whether it runs creator or partner programs and where to apply, and any recent controversy. Use its public business contact pages only. Don't look for private or personal contact details.`);
  await progress("Drafting the message");
  const { data, provenance } = await generate({
    task: "sponsor.outreach", schema: z.object({ fit: z.string(), outreach: z.string().describe("Email under 170 words, with a subject line first") }),
    prompt: `Draft a sponsorship pitch. State only channel figures given here. If the channel is new, say so and offer something realistic. Use [Your name] for the sender.\n${channelBrief(channel)}\n${asData("measured channel figures, last 90 days", t.provenance === "live" ? t : "none yet")}\n${asData("brand", { name: s.brand, category: s.category, contact: s.contactName, research: web?.notes })}`,
    simulate: () => ({ fit: "Not researched. Add an AI key for brand research.", outreach: `Subject: Working together on ${channel.name}\n\nHi ${s.contactName || "there"},\n\nI run ${channel.name}, a YouTube channel for ${channel.audience || "[your audience]"}. I think ${s.brand} would be useful to them because [your reason].\n\nI'd like to propose ${s.deliverables || "[what you offer]"}. Every sponsored video is clearly disclosed.\n\nWould you be open to a short call?\n\n[Your name]` }),
  });
  await db.update(sp).set({ research: [data.fit, web?.notes].filter(Boolean).join("\n\n"), researchSources: web?.sources ?? [], outreach: data.outreach }).where(eq(sp.id, id));
  await record({ channelId, actor: provenance === "live" ? "AI" : "Template", action: "generated", summary: `Drafted outreach to ${s.brand}. Nothing was sent` });
  return `Outreach draft for ${s.brand} is ready. Nothing was sent`;
}

// ---------- offers and leads ----------
export const listOffers = async (channelId: string) => {
  const [offers, leads] = await Promise.all([db.select().from(schema.offers).where(eq(schema.offers.channelId, channelId)).orderBy(desc(schema.offers.createdAt)), db.select({ l: schema.leads, offer: schema.offers.name }).from(schema.leads).innerJoin(schema.offers, eq(schema.offers.id, schema.leads.offerId)).where(eq(schema.offers.channelId, channelId)).orderBy(desc(schema.leads.createdAt))]);
  return { offers, leads: leads.map((x) => ({ ...x.l, offer: x.offer })) };
};
export async function saveOffer(channelId: string, id: string | undefined, v: Omit<typeof schema.offers.$inferInsert, "id" | "channelId" | "slug" | "createdAt">) {
  if (id) { const r = await db.update(schema.offers).set(v).where(and(eq(schema.offers.id, id), eq(schema.offers.channelId, channelId))).returning(); if (!r.length) throw new UserError("That offer no longer exists."); return; }
  await db.insert(schema.offers).values({ channelId, slug: uniqueSlug(v.name), ...v });
}
