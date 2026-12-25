import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { record } from "@/lib/activity";
import { getCredential } from "@/lib/credentials";
import { UserError } from "@/lib/errors";
import { median } from "@/lib/format";
import { getSettings } from "@/lib/settings";
import type { NicheEvidence, NicheProfile, ScoreEntry } from "@/lib/types";
import type { JobContext } from "@/jobs/queue";
import { asData, generate, research } from "@/providers/llm";
import { getChannels, getVideos, searchVideos } from "@/providers/youtube";
import { channelBrief, getChannel } from "./channels";
import { CATEGORIES, NICHE_SEEDS, seedTopics } from "./niche-seeds";

export const CRITERIA = {
  demand: "Audience demand", trend: "Search interest and trend", competition: "Room against competitors", gaps: "Content gaps",
  intent: "Purchase intent", advertiser: "Advertiser suitability", rpm: "Ad revenue potential", affiliate: "Affiliate opportunities",
  sponsorship: "Sponsorship potential", products: "Digital product potential", ease: "Ease of production", sustainability: "Long-term sustainability",
} as const;
export type Criterion = keyof typeof CRITERIA;
const KEYS = Object.keys(CRITERIA) as Criterion[];
const clamp = (n: number) => Math.round(Math.min(10, Math.max(0, n)) * 10) / 10;

/** Weighted average on a 0 to 100 scale, plus the share of the weight that rests on measured data. */
export function totalScore(scores: ScoreEntry[], weights: Record<string, number>) {
  let sum = 0, w = 0, live = 0;
  for (const s of scores) {
    const k = weights[s.criterion] ?? 1;
    sum += s.score * k; w += k;
    if (s.provenance === "live") live += k;
  }
  return w ? { total: Math.round((sum / w) * 10), measuredPct: Math.round((live / w) * 100) } : { total: 0, measuredPct: 0 };
}

type Sample = { views: number; publishedAt: Date; subscribers: number | null };
export function measure(sample: Sample[], now = new Date()) {
  const age = (d: Date) => Math.max(1, (now.getTime() - d.getTime()) / 864e5);
  const known = sample.filter((s) => s.subscribers != null) as (Sample & { subscribers: number })[];
  return {
    sampledVideos: sample.length,
    medianViews: Math.round(median(sample.map((s) => s.views))),
    medianViewsPerDay: Math.round(median(sample.map((s) => s.views / age(s.publishedAt)))),
    medianSubscribers: Math.round(median(known.map((s) => s.subscribers))),
    smallChannelShare: known.length ? known.filter((s) => s.subscribers < 100_000 && s.views > s.subscribers).length / known.length : 0,
    recentShare: sample.length ? sample.filter((s) => age(s.publishedAt) <= 90).length / sample.length : 0,
  };
}
/** Four criteria come from the YouTube sample. Each rationale states the measurement it rests on. */
export function measuredScores(m: ReturnType<typeof measure>): ScoreEntry[] {
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const e = (criterion: Criterion, score: number, rationale: string): ScoreEntry => ({ criterion, score: clamp(score), provenance: "live", rationale });
  return [
    e("demand", (Math.log10(m.medianViewsPerDay + 1) / 4) * 10, `Top results get a median of ${m.medianViewsPerDay.toLocaleString("en")} views a day (10,000 scores 10).`),
    e("trend", (m.recentShare / 0.25) * 5, `${pct(m.recentShare)} of the past year's top results are under 90 days old (25% would be steady).`),
    e("competition", ((7 - Math.log10(m.medianSubscribers + 1)) / 4) * 10, `The median ranking channel has ${m.medianSubscribers.toLocaleString("en")} subscribers. Smaller scores higher.`),
    e("gaps", (m.smallChannelShare / 0.3) * 10, `${pct(m.smallChannelShare)} of top results come from channels under 100,000 subscribers that got more views than they have subscribers.`),
  ];
}

async function sampleYouTube(query: string, region: string, language: string) {
  const ids = await searchVideos(query, { region, language, publishedAfter: new Date(Date.now() - 365 * 864e5), max: 50 });
  if (ids.length < 5) return null;
  const videos = await getVideos(ids);
  const subs = new Map((await getChannels(videos.map((v) => v.snippet.channelId))).map((c) => [c.id, c.statistics.hiddenSubscriberCount ? null : Number(c.statistics.subscriberCount ?? 0)]));
  return measure(videos.map((v) => ({ views: Number(v.statistics?.viewCount ?? 0), publishedAt: new Date(v.snippet.publishedAt), subscribers: subs.get(v.snippet.channelId) ?? null })));
}

const candidateSchema = z.object({ name: z.string(), query: z.string().describe("The phrase a viewer would type into YouTube search, 2 to 5 words") });
const profileSchema = z.object({
  audience: z.string(), problems: z.array(z.string()), landscape: z.string().describe("The competitive landscape, in two to four sentences"),
  demand: z.string(), differentiation: z.string(), topics: z.array(z.string()).describe("At least 30 distinct, specific video topics"),
  affiliateProducts: z.array(z.string()), sponsorCategories: z.array(z.string()), digitalProducts: z.array(z.string()),
  effort: z.string().describe("What producing one video takes"), risks: z.array(z.string()),
  rpmNote: z.string().describe("Qualitative note on ad rates. Any figure must be called an estimate and name its source"),
  scores: z.object(Object.fromEntries(KEYS.map((k) => [k, z.object({ score: z.number().describe(`0 to 10, higher is better for a new channel. ${CRITERIA[k]}`), rationale: z.string() })])) as Record<Criterion, z.ZodObject<{ score: z.ZodNumber; rationale: z.ZodString }>>),
});

/** What a niche looks like without research. Always stored as simulated. */
export const templateProfile = (category: (typeof CATEGORIES)[number]) => {
  const seed = NICHE_SEEDS[category];
  return {
    audience: seed.audience, problems: seed.problems, landscape: "Not researched. Add an AI key and a YouTube API key to get a real assessment.",
    demand: "Not measured.", differentiation: "Show the full process on one real example, including what went wrong.", topics: seedTopics(seed),
    affiliateProducts: seed.affiliate, sponsorCategories: seed.sponsors, digitalProducts: seed.products,
    effort: "Not assessed.", risks: [seed.risk], rpmNote: "No figure available without research.",
    scores: Object.fromEntries(KEYS.map((k, i) => [k, { score: seed.scores[i], rationale: "Starting judgement from a built-in template, not a measurement." }])) as z.infer<typeof profileSchema>["scores"],
  };
};
export async function discover({ job, progress }: JobContext) {
  const channelId = job.channelId!;
  const channel = await getChannel(channelId);
  const { categories, notes } = z.object({ categories: z.array(z.enum(CATEGORIES)).min(1).max(6), notes: z.string().default("") }).parse(job.payload);
  const hasYouTube = !!(await getCredential("YOUTUBE_API_KEY"));
  const existing = (await db.select({ name: schema.niches.name }).from(schema.niches).where(eq(schema.niches.channelId, channelId))).map((n) => n.name);
  let made = 0;
  for (const category of categories) {
    const seed = NICHE_SEEDS[category];
    await progress(`Researching ${category} (${made + 1} of ${categories.length})`);
    const { data: cand } = await generate({
      task: "niche.candidate", schema: candidateSchema,
      prompt: `Suggest one focused YouTube niche inside "${category}" that a new, small channel could serve well for years. Do not pick it only because it is trending. Avoid these existing ones: ${existing.join("; ") || "none"}.\n${channelBrief(channel)}\n${asData("creator notes", notes)}`,
      simulate: () => ({ name: seed.name, query: seed.query }),
    });
    // A job that is retried must not add the same niche twice.
    if (existing.some((n) => n.toLowerCase() === cand.name.toLowerCase())) { made++; continue; }
    const m = hasYouTube ? await sampleYouTube(cand.query, channel.country, channel.language) : null;
    const web = await research("niche.research", `For the YouTube niche "${cand.name}" (audience country ${channel.country}): what evidence is there of demand, typical ad rates, affiliate programs and commission levels, sponsors active on YouTube, and risks?`);
    const { data: p, provenance } = await generate({
      task: "niche.profile", schema: profileSchema,
      prompt: `Assess the YouTube niche "${cand.name}" for a new channel. Score every criterion from 0 to 10 where higher is better for the creator: for "competition", 10 means wide open. Be willing to score low. Base claims on the material below, and say when something is only your judgement. Give at least 30 specific topics.\n${channelBrief(channel)}\n${asData("youtube sample", m ?? "not available")}\n${asData("web research", web?.notes ?? "not available")}`,
      simulate: () => templateProfile(category),
    });
    let topics = unique(p.topics);
    if (topics.length < 30) {
      const { data: more } = await generate({
        task: "niche.topics", schema: z.object({ topics: z.array(z.string()) }),
        prompt: `List 30 more specific video topics for "${cand.name}" that don't repeat these:\n${asData("existing", topics)}`, simulate: () => ({ topics: [] }),
      });
      topics = unique([...topics, ...more.topics]);
    }
    const measured = m ? measuredScores(m) : [];
    const scores: ScoreEntry[] = KEYS.map((k) => measured.find((s) => s.criterion === k) ?? {
      criterion: k, score: clamp(p.scores[k].score), rationale: p.scores[k].rationale, provenance: provenance === "live" ? "estimate" : "simulated",
    });
    const { scores: _, ...rest } = p;
    void _;
    const profile: NicheProfile = { ...rest, topics };
    const evidence: NicheEvidence = { query: cand.query, ...(m ?? {}), collectedAt: new Date().toISOString(), sources: web?.sources ?? [], notes: web?.notes ?? "" };
    await db.insert(schema.niches).values({ channelId, name: cand.name, category, scores, profile, evidence, provenance: provenance === "live" ? "estimate" : "simulated" });
    existing.push(cand.name);
    made++;
  }
  await record({ channelId, actor: "Automation", action: "generated", summary: `Researched ${made} niche${made === 1 ? "" : "s"}` });
  return `${made} niche${made === 1 ? "" : "s"} ready to compare`;
}
const unique = (xs: string[]) => [...new Map(xs.map((x) => [x.trim().toLowerCase(), x.trim()])).values()].filter(Boolean);

export async function decideNiche(channelId: string, id: string, status: "approved" | "rejected" | "candidate", user: { id: string; name: string }) {
  const where = and(eq(schema.niches.id, id), eq(schema.niches.channelId, channelId));
  await db.transaction(async (tx) => {
    const [n] = await tx.update(schema.niches).set({ status }).where(where).returning();
    if (!n) throw new UserError("That niche no longer exists.");
    // One approved niche at a time, so everything downstream has a single basis.
    if (status === "approved") await tx.update(schema.niches).set({ status: "candidate" }).where(and(eq(schema.niches.channelId, channelId), eq(schema.niches.status, "approved"), ne(schema.niches.id, id)));
    await tx.insert(schema.activity).values({ channelId, userId: user.id, actor: user.name, action: status === "candidate" ? "changed" : status, summary: `${status === "candidate" ? "Reopened" : status === "approved" ? "Approved" : "Rejected"} the niche "${n.name}"` });
  });
}
export async function listNiches(channelId: string) {
  const [rows, { weights }] = await Promise.all([db.select().from(schema.niches).where(eq(schema.niches.channelId, channelId)), getSettings()]);
  return rows.map((n) => ({ ...n, ...totalScore(n.scores, weights) })).sort((a, b) => Number(b.status === "approved") - Number(a.status === "approved") || b.total - a.total);
}
