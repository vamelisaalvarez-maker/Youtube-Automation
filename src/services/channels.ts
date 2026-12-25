import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { record } from "@/lib/activity";
import { UserError } from "@/lib/errors";
import { asData, generate } from "@/providers/llm";
import { DEFAULT_BRAND } from "@/lib/types";

export type Channel = typeof schema.channels.$inferSelect;
export type Item = typeof schema.items.$inferSelect;

export async function getChannel(id: string): Promise<Channel> {
  const [c] = await db.select().from(schema.channels).where(eq(schema.channels.id, id));
  if (!c) throw new UserError("That channel no longer exists.");
  return c;
}
export async function createChannel(v: { name: string; language: string; country: string; currency: string }) {
  const [c] = await db.insert(schema.channels).values({ ...v, brand: DEFAULT_BRAND }).returning();
  return c;
}
/** Loads an item and checks that it belongs to the channel. */
export async function getItem(channelId: string, itemId: string): Promise<Item> {
  const [i] = await db.select().from(schema.items).where(and(eq(schema.items.id, itemId), eq(schema.items.channelId, channelId)));
  if (!i) throw new UserError("That video isn't in this channel.");
  return i;
}
export async function approvedNiche(channelId: string) {
  const [n] = await db.select().from(schema.niches)
    .where(and(eq(schema.niches.channelId, channelId), eq(schema.niches.status, "approved"))).orderBy(desc(schema.niches.createdAt)).limit(1);
  return n ?? null;
}
export async function requireNiche(channelId: string) {
  const n = await approvedNiche(channelId);
  if (!n) throw new UserError("Approve a niche first. Strategy, ideas and scripts are built on it.");
  return n;
}
export const channelBrief = (c: Channel) => asData("channel", {
  name: c.name, concept: c.concept, audience: c.audience, pillars: c.pillars, tone: c.tone, language: c.language, country: c.country,
});

const strategySchema = z.object({
  concept: z.string().describe("Two or three sentences: what the channel does, for whom, and what makes it different"),
  audience: z.string(), pillars: z.array(z.string()).describe("Three to five content pillars, a few words each"),
  tone: z.string().describe("One line describing how the narrator speaks"), tagline: z.string().describe("Under eight words"),
});
/** Fills in the channel's identity from its approved niche. Everything stays editable under Settings. */
export async function draftStrategy(channelId: string) {
  const [c, n] = await Promise.all([getChannel(channelId), requireNiche(channelId)]);
  const { data, provenance } = await generate({
    task: "strategy", schema: strategySchema,
    prompt: `Define the identity of a new YouTube channel in this niche. Write in the channel's language.\n${channelBrief(c)}\n${asData("niche", { name: n.name, ...n.profile })}`,
    simulate: () => ({
      concept: `${c.name} covers ${n.name.toLowerCase()}. ${n.profile.differentiation}`, audience: n.profile.audience,
      pillars: ["How-to guides", "Honest comparisons", "Common mistakes"], tone: "Clear, friendly and practical", tagline: n.name.split(/\s+/).slice(0, 7).join(" "),
    }),
  });
  await db.update(schema.channels).set({
    concept: data.concept, audience: data.audience, pillars: data.pillars.slice(0, 6), tone: data.tone, brand: { ...c.brand, tagline: data.tagline },
  }).where(eq(schema.channels.id, channelId));
  await record({ channelId, actor: provenance === "live" ? "AI" : "Template", action: "generated", summary: "Drafted the channel strategy" });
  return "Channel strategy drafted";
}
