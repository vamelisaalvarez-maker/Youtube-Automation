import { and, asc, eq, gte, isNull, lte } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { record } from "@/lib/activity";
import { UserError } from "@/lib/errors";
import { addDays, isoDay } from "@/lib/format";
import { similarity } from "@/lib/text";
import type { JobContext } from "@/jobs/queue";
import type { Brief } from "@/lib/types";
import type { ItemStatus } from "@/db/schema";
import { asData, generate, research } from "@/providers/llm";
import { channelBrief, getChannel, getItem, requireNiche } from "./channels";
import { insights } from "./analytics";

const t = schema.items;
export const VIDEO_FORMATS = ["Tutorial", "Comparison", "Problem solving", "Explainer", "Story", "Series episode", "List", "Review"] as const;

export const briefSchema = z.object({
  primaryKeyword: z.string().trim().min(1), secondaryKeywords: z.array(z.string()), audience: z.string(), intent: z.string(), problem: z.string(),
  angle: z.string(), videoFormat: z.string(), durationMinutes: z.coerce.number().min(0.25).max(180), hook: z.string(), talkingPoints: z.array(z.string()),
  cta: z.string(), monetization: z.string(), complexity: z.enum(["low", "medium", "high"]), pillar: z.string(),
});
const ideaSchema = z.object({
  title: z.string(), primaryKeyword: z.string(), secondaryKeywords: z.array(z.string()), audience: z.string(),
  intent: z.string().describe("What the viewer wants when searching: learn, compare, fix, buy"), problem: z.string(), angle: z.string().describe("What makes this video different from what already exists"),
  videoFormat: z.enum(VIDEO_FORMATS), durationMinutes: z.number(), hook: z.string().describe("The first spoken sentence"), talkingPoints: z.array(z.string()),
  cta: z.string(), monetization: z.string().describe("A fitting way to earn, or 'None' when nothing fits naturally"), complexity: z.enum(["low", "medium", "high"]), pillar: z.string(),
});
export type IdeaRequest = { count: number; format: "long" | "short"; strategy: "evergreen" | "trending"; theme: string };

export async function generateIdeas(channelId: string, r: IdeaRequest, actor = "AI") {
  const [channel, niche] = await Promise.all([getChannel(channelId), requireNiche(channelId)]);
  const existing = (await db.select({ title: t.title }).from(t).where(eq(t.channelId, channelId))).map((x) => x.title);
  const [learned, trends] = await Promise.all([
    insights(channelId, 90),
    r.strategy === "trending" ? research("ideas.trends", `What changed or became popular in the last 30 days in "${niche.name}" that viewers would want explained? ${r.theme}`) : null,
  ]);
  const { data, provenance } = await generate({
    task: "ideas", schema: z.object({ ideas: z.array(ideaSchema) }),
    prompt: `Create ${r.count} original ${r.format === "short" ? "YouTube Shorts (under 60 seconds, one point each)" : "long-form YouTube video"} ideas with a ${r.strategy} strategy. Mix tutorials, comparisons, problem solving and storytelling. Each must stand on its own and add something existing videos don't. Don't repeat or lightly reword existing titles.
${channelBrief(channel)}\n${asData("niche", { name: niche.name, ...niche.profile })}\n${asData("focus requested by the creator", r.theme || "none")}\n${asData("existing titles", existing)}\n${asData("what the channel's own results suggest", learned.map((i) => i.text))}\n${asData("recent developments", trends ? { notes: trends.notes, sources: trends.sources } : "not researched")}`,
    simulate: () => ({ ideas: templateIdeas(niche.profile.topics, existing, r, niche.profile.audience, niche.profile.problems) }),
  });
  const kept: typeof data.ideas = [];
  for (const i of data.ideas) {
    if ([...existing, ...kept.map((k) => k.title)].some((x) => similarity(x, i.title) >= 0.8)) continue;
    kept.push(i);
    if (kept.length === r.count) break;
  }
  if (!kept.length) throw new UserError("Every idea was too close to one you already have. Add a theme or change the format and try again.");
  const rows = await db.insert(t).values(kept.map(({ title, ...brief }) => ({
    channelId, nicheId: niche.id, title: title.slice(0, 100), format: r.format, strategy: r.strategy, provenance: provenance === "live" ? "estimate" as const : "simulated" as const,
    brief: { ...brief, durationMinutes: r.format === "short" ? Math.min(1, brief.durationMinutes) : Math.max(2, brief.durationMinutes) } satisfies Brief,
  }))).returning();
  await record({ channelId, actor, action: "generated", summary: `Added ${rows.length} ${r.format === "short" ? "Shorts" : "long-form"} idea${rows.length === 1 ? "" : "s"}` });
  return rows;
}
function templateIdeas(topics: string[], existing: string[], r: IdeaRequest, audience: string, problems: string[]) {
  const label = (s: string) => (r.format === "short" ? `${s} in under a minute` : s);
  return topics.map(label).filter((x) => !existing.some((e) => similarity(e, x) >= 0.8)).slice(0, r.count).map((title, i) => ({
    title, primaryKeyword: title.toLowerCase().replace(/^(how to|a simple system for|what nobody explains about|\d+ common mistakes with)\s+/, "").slice(0, 60), secondaryKeywords: [],
    audience, intent: "Learn", problem: problems[i % Math.max(1, problems.length)] ?? "", angle: "[Add what you know or tested that others don't show]",
    videoFormat: VIDEO_FORMATS[i % 4], durationMinutes: r.format === "short" ? 0.75 : 6, hook: `[Write the first sentence about: ${title}]`,
    talkingPoints: ["The problem in one real example", "The first step", "What usually goes wrong", "How to check that it worked"],
    cta: "Subscribe for the next step", monetization: "None yet", complexity: "low" as const, pillar: "How-to guides",
  }));
}

/** Evenly spaced publishing days. Long-form and Shorts are spread separately so they don't pile up. */
export function spreadDates(start: string, days: number, longPerWeek: number, shortsPerWeek: number) {
  const lay = (perWeek: number, format: "long" | "short", offset: number) => {
    const n = Math.floor((days / 7) * perWeek);
    return Array.from({ length: n }, (_, i) => ({ day: addDays(start, Math.min(days - 1, Math.floor(((i + offset) * days) / n))), format }));
  };
  return [...lay(longPerWeek, "long", 0.25), ...lay(shortsPerWeek, "short", 0.6)].sort((a, b) => a.day.localeCompare(b.day));
}
/** Plans 30, 60 or 90 days: places unscheduled ideas on free slots first, then writes only the missing ones. */
export async function fillCalendar({ job, progress }: JobContext) {
  const channelId = job.channelId!;
  const p = z.object({ days: z.number().int().min(7).max(90), longPerWeek: z.number().min(0).max(7), shortsPerWeek: z.number().min(0).max(14), start: z.string() }).parse(job.payload);
  await requireNiche(channelId);
  let placed = 0;
  for (const format of ["long", "short"] as const) {
    const slots = spreadDates(p.start, p.days, format === "long" ? p.longPerWeek : 0, format === "short" ? p.shortsPerWeek : 0).map((s) => s.day);
    const taken = await db.select({ d: t.plannedFor }).from(t).where(and(eq(t.channelId, channelId), eq(t.format, format), gte(t.plannedFor, p.start), lte(t.plannedFor, addDays(p.start, p.days))));
    for (const x of taken) { const at = slots.indexOf(x.d!); if (at >= 0) slots.splice(at, 1); else slots.pop(); }
    const free = () => db.select().from(t).where(and(eq(t.channelId, channelId), eq(t.format, format), isNull(t.plannedFor), eq(t.status, "idea"))).orderBy(asc(t.createdAt));
    let pool = await free();
    // Batches keep each request small and let later ideas see the earlier ones.
    for (let tries = 0; pool.length < slots.length && tries < 6; tries++) {
      await progress(`Writing ideas for ${slots.length - pool.length} open ${format === "long" ? "video" : "Shorts"} slots`);
      try { await generateIdeas(channelId, { count: Math.min(12, slots.length - pool.length), format, strategy: tries % 3 === 2 ? "trending" : "evergreen", theme: "" }); }
      catch (e) { if (e instanceof UserError && /too close/.test(e.message)) break; throw e; }
      pool = await free();
    }
    for (const [i, day] of slots.entries()) {
      if (!pool[i]) break;
      await db.update(t).set({ plannedFor: day }).where(eq(t.id, pool[i].id));
      placed++;
    }
  }
  await record({ channelId, actor: "Automation", action: "changed", summary: `Planned ${placed} videos over ${p.days} days` });
  return `${placed} videos planned over ${p.days} days`;
}

/** Stages a person may set by hand. The rest are reached only by doing the work: approval, rendering, publishing. */
export const MANUAL_STATUSES: ItemStatus[] = ["idea", "researching"];
export const LOCKED: ItemStatus[] = ["scheduled", "published", "performance_review"];
export async function updateItem(channelId: string, id: string, v: { title: string; brief: Brief; strategy: "evergreen" | "trending" }, actor: string) {
  const item = await getItem(channelId, id);
  if (LOCKED.includes(item.status)) throw new UserError("This video is already scheduled or published, so its plan can't change.");
  await db.update(t).set({ ...v, provenance: "manual" }).where(eq(t.id, id));
  await record({ channelId, itemId: id, actor, action: "changed", summary: `Edited the idea "${v.title}"` });
}
export async function planItem(channelId: string, id: string, plannedFor: string | null) {
  const item = await getItem(channelId, id);
  if (LOCKED.includes(item.status)) throw new UserError("This video already has a publishing date on YouTube. Change it there.");
  await db.update(t).set({ plannedFor }).where(eq(t.id, id));
}
export async function decideIdea(channelId: string, id: string, approve: boolean, actor: string) {
  const item = await getItem(channelId, id);
  if (!MANUAL_STATUSES.includes(item.status)) throw new UserError("Work on this video has already started.");
  await db.update(t).set({ status: approve ? "researching" : "idea" }).where(eq(t.id, id));
  await record({ channelId, itemId: id, actor, action: approve ? "approved" : "changed", summary: `${approve ? "Approved" : "Reopened"} the idea "${item.title}"` });
}
export async function deleteItem(channelId: string, id: string, actor: string) {
  const item = await getItem(channelId, id);
  if (LOCKED.includes(item.status)) throw new UserError("A scheduled or published video can't be deleted here.");
  await db.delete(t).where(eq(t.id, id));
  await record({ channelId, actor, action: "changed", summary: `Deleted "${item.title}"` });
}
export async function createIdea(channelId: string, v: { title: string; format: "long" | "short"; primaryKeyword: string }, actor: string) {
  const [niche, channel] = await Promise.all([requireNiche(channelId), getChannel(channelId)]);
  const [row] = await db.insert(t).values({
    channelId, nicheId: niche.id, title: v.title, format: v.format, provenance: "manual",
    brief: { primaryKeyword: v.primaryKeyword, secondaryKeywords: [], audience: channel.audience || niche.profile.audience, intent: "Learn", problem: "", angle: "", videoFormat: "Tutorial", durationMinutes: v.format === "short" ? 0.75 : 6, hook: "", talkingPoints: [], cta: "", monetization: "", complexity: "medium", pillar: channel.pillars[0] ?? "" },
  }).returning();
  await record({ channelId, itemId: row.id, actor, action: "generated", summary: `Added the idea "${v.title}"` });
  return row;
}
/** Daily research: a few timely ideas for the creator to accept or delete. */
export async function dailyTopics({ job }: JobContext) {
  const rows = await generateIdeas(job.channelId!, { count: 3, format: "long", strategy: "trending", theme: `Today is ${isoDay(new Date())}` }, "Automation");
  return `${rows.length} new topic ideas`;
}
