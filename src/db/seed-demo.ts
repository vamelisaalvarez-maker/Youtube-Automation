import { and, eq, inArray } from "drizzle-orm";
import { addDays, isoDay } from "@/lib/format";
import type { Brief, ScriptContent } from "@/lib/types";
import { DEFAULT_BRAND } from "@/lib/types";
import { planLaunch } from "@/services/launch";
import { CATEGORIES, NICHE_SEEDS } from "@/services/niche-seeds";
import { CRITERIA, templateProfile } from "@/services/niches";
import { db, pool, schema } from ".";

/** Adds one channel flagged as a demo. Every figure in it is made up and marked Simulated in the app. Safe to run again: it replaces only the demo channel. */
let s = 42;
const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
const day = (n: number) => addDays(isoDay(new Date()), n), at = (n: number) => new Date(Date.now() + n * 864e5), p = "simulated" as const;

const brief = (k: string, extra: Partial<Brief> = {}): Brief => ({ primaryKeyword: k, secondaryKeywords: [`${k} for beginners`, `how to use ${k}`], audience: "Owners of small businesses who work alone", intent: "Learn how to do it", problem: `They lose hours each week because ${k} feels complicated.`, angle: "Shown on a real screen, including what went wrong", videoFormat: "Tutorial", durationMinutes: 8, hook: "Stop typing the same reply every morning.", talkingPoints: ["What to prepare", "Set it up in three steps", "The mistake to avoid"], cta: "Get the free checklist", monetization: "Affiliate tool, checklist", complexity: "medium", pillar: "Workflows", ...extra });
const script = (title: string): ScriptContent => ({
  hook: "Stop typing the same reply every morning.", music: "Quiet, steady", engagementPrompt: "Which task do you want gone first?", cta: "Get the free checklist", originalInsight: "Example text for the demo", sources: [], needsFactCheck: true,
  scenes: [["Hook", "title", "Stop typing the same reply every morning.", [title]], ["What you need", "bullets", "You need an inbox, a list of common questions, and twenty quiet minutes.", ["Your inbox", "Common questions", "Twenty minutes"]], ["Set it up", "steps", "Collect the questions, write one good answer for each, then save them as templates.", ["Collect questions", "Write one answer each", "Save as templates"]], ["Wrap up", "title", "Start with one question today, and add another tomorrow.", ["Start with one"]]].map(([heading, visual, narration, onScreenText], i) => ({ heading, section: i ? "main" : "hook", narration, onScreenText, visual, footage: "Screen recording", visualPrompt: "", sfx: "", editing: "", transition: i ? "dissolve" : "cut" })) as ScriptContent["scenes"],
});

export async function seedDemo() {
  const old = await db.select({ id: schema.channels.id }).from(schema.channels).where(eq(schema.channels.isDemo, true));
  if (old.length) await db.delete(schema.channels).where(and(eq(schema.channels.isDemo, true), inArray(schema.channels.id, old.map((o) => o.id))));
  const [c] = await db.insert(schema.channels).values({ name: "Demo: Simple AI at Work", isDemo: true, concept: "Short, tested AI workflows for people who run a small business alone.", audience: "Freelancers and shop owners with little time", pillars: ["Workflows", "Tool reviews", "Mistakes to avoid"], tone: "Calm, practical, honest about limits", brand: { ...DEFAULT_BRAND, tagline: "Less busywork" } }).returning();
  const channelId = c.id;

  const picks = CATEGORIES.slice(0, 4).map((category) => ({ category, name: NICHE_SEEDS[category].name, made: templateProfile(category) }));
  const niches = await db.insert(schema.niches).values(picks.map(({ category, name, made: { scores, ...profile } }, i) => ({ channelId, category, name, provenance: p, status: i ? "candidate" as const : "approved" as const, profile, evidence: { sources: [], notes: "" }, scores: Object.keys(CRITERIA).map((criterion) => ({ criterion, ...scores[criterion as keyof typeof scores], provenance: p })) }))).returning();

  const rivals = await db.insert(schema.competitors).values([["Example Channel A", 128000], ["Example Channel B", 24500], ["Example Channel C", 7300]].map(([title, subscribers], i) => ({ channelId, ytChannelId: `demo-${channelId}-${i}`, title: String(title), url: "https://www.youtube.com", subscribers: Number(subscribers), questions: i ? [] : ["Does this work with a free account?", "How do you keep customer data private?"], provenance: p, lastSyncedAt: new Date() }))).returning();
  const topics = ["email templates", "meeting notes", "invoice reminders", "customer replies", "product descriptions", "weekly planning", "social captions", "data cleanup"];
  await db.insert(schema.competitorVideos).values(rivals.flatMap((r, k) => topics.map((t, i) => ({ competitorId: r.id, ytVideoId: `demo${k}${i}`, title: `Example video about ${t}`, publishedAt: at(-7 * i - k), views: Math.round((r.subscribers! / 12) * (0.4 + rnd()) * (i === 2 ? 5 : 1)), likes: Math.round(rnd() * 900), comments: Math.round(rnd() * 90), durationSec: i % 4 === 3 ? 45 : 380 + Math.round(rnd() * 400), provenance: p }))));

  const mk = (title: string, status: (typeof schema.items.$inferInsert)["status"], plannedFor: string | null, k: string, format: "long" | "short" = "long") => ({ channelId, nicheId: niches[0].id, title, format, status, plannedFor, brief: brief(k, format === "short" ? { durationMinutes: 0.75, videoFormat: "Quick tip" } : {}), provenance: p });
  const items = await db.insert(schema.items).values([
    mk("Answer customer emails in half the time", "script_draft", day(2), "email templates"), mk("One prompt that cleans messy meeting notes", "researching", day(5), "meeting notes", "short"),
    mk("Set up invoice reminders that run themselves", "researching", day(9), "invoice reminders"), mk("Three AI mistakes that annoy customers", "idea", day(12), "ai mistakes", "short"),
    mk("Plan your whole week in 15 minutes", "idea", day(16), "weekly planning"), mk("Write product descriptions people read", "idea", null, "product descriptions"), mk("Is a paid AI plan worth it for one person?", "idea", day(23), "paid ai plan"),
  ]).returning();
  await db.insert(schema.scripts).values({ itemId: items[0].id, version: 1, style: "Channel tone", content: script(items[0].title), provenance: p });

  const vids = topics.map((t, i) => ({ channelId, ytVideoId: `demo-v${i}`, title: `Demo video: ${t}`, publishedAt: at(-84 + i * 11), durationSec: i % 3 === 2 ? 48 : 420 + i * 25, isShort: i % 3 === 2, topic: ["Workflows", "Tool reviews", "Mistakes to avoid"][i % 3], impressions: 9000 + Math.round(rnd() * 22000), ctr: 2.4 + rnd() * 4.8, provenance: p, retention: i % 3 === 2 ? null : Array.from({ length: 21 }, (_, k) => ({ at: k / 20, ratio: Math.round((0.3 + 0.7 * Math.exp((-k / 20) * (2 + rnd() * 0.3))) * 1000) / 1000 })) }));
  await db.insert(schema.ytVideos).values(vids);
  const daily: (typeof schema.videoDaily.$inferInsert)[] = [];
  vids.forEach((v, i) => { for (let d = -84 + i * 11; d < 0; d++) { const age = d + 84 - i * 11, views = Math.round((v.isShort ? 260 : 120) * (0.6 + (i % 4) * 0.35) * (Math.exp(-age / 9) * 2.2 + 0.35) * (0.8 + rnd() * 0.4)); daily.push({ channelId, ytVideoId: v.ytVideoId, day: day(d), views, watchMinutes: (views * v.durationSec * (v.isShort ? 0.7 : 0.4 + (i % 3) * 0.05)) / 60, likes: Math.round(views * 0.04), comments: Math.round(views * 0.005), shares: Math.round(views * 0.006), subsGained: Math.round(views * (0.006 + (i % 4) * 0.002)), provenance: p }); } });
  await db.insert(schema.videoDaily).values(daily);
  const days = [...new Set(daily.map((d) => d.day))];
  await db.insert(schema.channelDaily).values(days.map((d) => { const r = daily.filter((x) => x.day === d), sum = (f: (x: (typeof r)[number]) => number) => r.reduce((n, x) => n + f(x), 0); return { channelId, day: d, views: sum((x) => x.views), watchMinutes: sum((x) => x.watchMinutes), likes: sum((x) => x.likes!), comments: sum((x) => x.comments!), shares: sum((x) => x.shares!), subsGained: sum((x) => x.subsGained!), subsLost: Math.round(rnd() * 2), shortsViews: sum((x) => (vids.find((v) => v.ytVideoId === x.ytVideoId)!.isShort ? x.views : 0)), provenance: p }; }));
  await db.insert(schema.trafficDaily).values(days.flatMap((d) => { const v = daily.filter((x) => x.day === d).reduce((n, x) => n + x.views, 0); return [["YT_SEARCH", 0.31], ["SHORTS", 0.27], ["RELATED_VIDEO", 0.19], ["SUBSCRIBER", 0.14], ["EXT_URL", 0.09]].map(([source, k]) => ({ channelId, day: d, source: String(source), views: Math.round(v * Number(k)), provenance: p })); }));

  await db.insert(schema.affiliateLinks).values({ channelId, program: "Example program", product: "Example email tool", url: "https://example.com/", slug: `demo-${channelId.slice(0, 8)}`, commission: "20%", keywords: ["inbox", "templates"], hasUsed: true });
  await db.insert(schema.sponsors).values([{ channelId, brand: "Example Software Co", category: "Software", stage: "contacted" as const, nextStepOn: day(3) }, { channelId, brand: "Example Bank", category: "Finance", stage: "prospect" as const }]);
  const thisMonth = isoDay(new Date()).slice(0, 7), lastMonth = addDays(`${thisMonth}-01`, -1).slice(0, 7);
  await db.insert(schema.transactions).values(([[lastMonth, "expense", "Software", 2900], [lastMonth, "revenue", "Affiliate commissions", 4150], [thisMonth, "expense", "AI usage", 1240], [thisMonth, "revenue", "Digital products", 3600], [thisMonth, "platform_fee", "Payment fees", 198]] as const).map(([m, kind, source, amountMinor]) => ({ channelId, kind, source, description: "Example", occurredOn: `${m}-01`, amountMinor, currency: "USD", rateToBase: 1, isDemo: true })));
  await db.insert(schema.launchTasks).values(planLaunch({ start: day(-4), hoursPerWeek: 12, hoursPerVideo: 8, budget: "low" }).tasks.map((t, i) => ({ channelId, ...t, doneAt: i < 4 ? new Date() : null })));
  await db.insert(schema.activity).values({ channelId, actor: "Setup", action: "generated", summary: "Created the demo channel with simulated data" });
  return c;
}
if (process.argv[1]?.includes("seed-demo")) { const c = await seedDemo(); console.log(`Created "${c.name}". Choose it from the channel menu at the top of the app.`); await pool.end(); }
