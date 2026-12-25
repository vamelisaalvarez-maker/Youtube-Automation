import { and, asc, eq, inArray, isNull, lte } from "drizzle-orm";
import { CronExpressionParser } from "cron-parser";
import { db, schema } from "@/db";
import { notify, record } from "@/lib/activity";
import { UserError } from "@/lib/errors";
import { addDays, isoDay, showDay } from "@/lib/format";
import { enqueue, type Handler, type Job, type JobContext } from "@/jobs/queue";
import { syncAnalytics } from "./analytics";
import { draftStrategy } from "./channels";
import { competitorReport, syncCompetitors } from "./competitors";
import { checkPolicies, runCompliance } from "./compliance";
import { dailyTopics, fillCalendar, generateIdeas, type IdeaRequest } from "./ideas";
import { yppStatus } from "./money";
import { getChannel } from "./channels";
import { discover } from "./niches";
import { researchSponsor } from "./partners";
import { checkStatus, moveToReview, upload, uploadFailed } from "./publishing";
import { render } from "./render";
import { performanceReport } from "./reports";
import { factCheck, generateScript, latestScript } from "./scripts";
import { generateSeo, getMetadata } from "./seo";
import { generateThumbnails } from "./thumbnails";

export const WORKFLOWS: Record<string, { name: string; what: string; cron: string; needs?: string }> = {
  "topics.daily": { name: "Daily topic research", what: "Adds three timely ideas for you to accept or delete.", cron: "0 6 * * *", needs: "An approved niche" },
  "competitors.sync": { name: "Competitor monitoring", what: "Updates tracked channels and their recent videos.", cron: "30 5 * * 1,4", needs: "A YouTube API key" },
  "competitors.report": { name: "Keyword and gap research", what: "Turns competitor data into keywords, gaps and trends.", cron: "0 7 * * 1", needs: "Updated competitors" },
  "calendar.weekly": { name: "Calendar upkeep", what: "Fills empty slots for the next 30 days.", cron: "0 7 * * 0", needs: "An approved niche" },
  "prepare.next": { name: "Script and metadata preparation", what: "Drafts scripts, fact checks and metadata for approved ideas due within 10 days.", cron: "0 8 * * *", needs: "Ideas you approved" },
  reminders: { name: "Production reminders", what: "Warns you about videos due soon, waiting reviews and sponsor follow-ups.", cron: "0 9 * * *" },
  "analytics.sync": { name: "Analytics sync", what: "Reads the last 90 days from YouTube.", cron: "15 4 * * *", needs: "A connected channel" },
  "report.weekly": { name: "Weekly report", what: "Compares the last 7 days with the week before.", cron: "0 10 * * 1" },
  "report.monthly": { name: "Monthly report", what: "Reviews the last 30 days.", cron: "0 10 1 * *" },
  "monetization.scan": { name: "Monetization tracking", what: "Tells you when partner program numbers are reached.", cron: "30 9 * * 1", needs: "Analytics" },
  "policy.check": { name: "Policy monitor", what: "Checks YouTube's official policy pages for changes.", cron: "0 5 * * 1" },
};
/** Never automated, whatever the schedule: a person has to press the button. */
export const HUMAN_ONLY = ["Publishing or scheduling a video", "Buying anything", "Paid promotion", "Contacting a sponsor", "Connecting or changing an account", "Replying to viewers"];

export const nextRun = (cron: string, tz: string, from = new Date()) => {
  try { return CronExpressionParser.parse(cron, { tz, currentDate: from }).next().toDate(); } catch { throw new UserError("That schedule or time zone isn't valid. Example: 0 6 * * * and Asia/Manila."); }
};
export async function listSchedules(channelId: string) {
  const rows = new Map((await db.select().from(schema.schedules).where(eq(schema.schedules.channelId, channelId))).map((r) => [r.type, r]));
  return Object.entries(WORKFLOWS).map(([type, w]) => ({ type, ...w, enabled: false, timezone: "UTC", nextRunAt: null as Date | null, lastRunAt: null as Date | null, ...rows.get(type) }));
}
export async function saveSchedule(channelId: string, v: { type: string; cron: string; timezone: string; enabled: boolean }, actor: string) {
  if (!WORKFLOWS[v.type]) throw new UserError("Unknown workflow.");
  const cron = v.cron.trim();
  if (cron.split(/\s+/).length !== 5) throw new UserError("A schedule has five parts: minute, hour, day of month, month, day of week.");
  const nextRunAt = nextRun(cron, v.timezone), after = nextRun(cron, v.timezone, nextRunAt);
  if (+after - +nextRunAt < 55 * 60_000) throw new UserError("Workflows can run at most once an hour.");
  const set = { cron, timezone: v.timezone, enabled: v.enabled, nextRunAt: v.enabled ? nextRunAt : null };
  await db.insert(schema.schedules).values({ channelId, type: v.type, ...set }).onConflictDoUpdate({ target: [schema.schedules.channelId, schema.schedules.type], set });
  await record({ channelId, actor, action: "changed", summary: `${v.enabled ? "Turned on" : "Turned off"} "${WORKFLOWS[v.type].name}"` });
}
/** Starts due workflows. Missed runs collapse into one, and each run is claimed once even with several workers. */
export async function tick(now = new Date()) {
  const s = schema.schedules;
  for (const row of await db.select().from(s).where(and(eq(s.enabled, true), lte(s.nextRunAt, now)))) {
    const claimed = await db.update(s).set({ nextRunAt: nextRun(row.cron, row.timezone, now), lastRunAt: now }).where(and(eq(s.id, row.id), eq(s.nextRunAt, row.nextRunAt!))).returning();
    if (claimed.length) await runWorkflow(row.channelId, row.type);
  }
}
export const runWorkflow = (channelId: string, type: string, requestedBy?: string) => {
  if (!WORKFLOWS[type]) throw new UserError("Unknown workflow.");
  return enqueue({ type, channelId, dedupeKey: `${type}:${channelId}`, requestedBy });
};

async function prepareNext({ job }: JobContext) {
  const channelId = job.channelId!, i = schema.items;
  const due = await db.select().from(i).where(and(eq(i.channelId, channelId), inArray(i.status, ["researching", "script_draft"]), lte(i.plannedFor, addDays(isoDay(new Date()), 10)))).orderBy(asc(i.plannedFor)).limit(3);
  let n = 0;
  for (const item of due) {
    const s = await latestScript(item.id);
    const next = !s ? "script.generate" : !s.factCheck ? "script.factcheck" : !(await getMetadata(item.id)) ? "seo.generate" : null;
    if (!next) continue;
    await enqueue({ type: next, channelId, itemId: item.id, payload: next === "script.generate" ? { style: "Channel tone" } : {}, dedupeKey: `${next}:${item.id}` });
    n++;
  }
  return n ? `Started ${n} preparation step${n === 1 ? "" : "s"}` : "Nothing to prepare";
}
async function reminders({ job }: JobContext) {
  const channelId = job.channelId!, i = schema.items, today = isoDay(new Date());
  const [due, waiting, sponsors] = await Promise.all([
    db.select().from(i).where(and(eq(i.channelId, channelId), lte(i.plannedFor, addDays(today, 3)), inArray(i.status, ["researching", "script_draft", "script_approved", "production", "video_ready"]))),
    db.select().from(i).where(and(eq(i.channelId, channelId), eq(i.status, "awaiting_review"))),
    db.select().from(schema.sponsors).where(and(eq(schema.sponsors.channelId, channelId), lte(schema.sponsors.nextStepOn, today), inArray(schema.sponsors.stage, ["prospect", "contacted", "negotiating", "agreed", "delivering"]))),
  ]);
  const open = new Set((await db.select({ t: schema.notifications.title }).from(schema.notifications).where(and(eq(schema.notifications.channelId, channelId), isNull(schema.notifications.readAt)))).map((x) => x.t));
  let n = 0;
  const say = async (title: string, href: string) => { if (!open.has(title)) { await notify(channelId, title, href); n++; } };
  for (const x of due) await say(`"${x.title}" is ${x.plannedFor! < today ? "overdue since" : "due"} ${showDay(x.plannedFor!)}`, `/scripts?item=${x.id}`);
  for (const x of waiting) await say(`"${x.title}" is waiting for your review`, `/publishing?item=${x.id}`);
  for (const x of sponsors) await say(`Follow up with ${x.brand}`, `/sponsors?id=${x.id}`);
  const moved = await moveToReview(channelId);
  for (const x of moved) await say(`A week has passed since "${x.title}" was published. Review how it did`, "/analytics");
  return `${n} reminder${n === 1 ? "" : "s"}`;
}
async function monetizationScan({ job }: JobContext) {
  const { tiers, provenance } = await yppStatus(await getChannel(job.channelId!));
  const met = tiers.filter((t) => t.numbersMet);
  if (provenance === "live") for (const t of met) await notify(job.channelId, `Your numbers reach the ${t.name.toLowerCase()} thresholds. Check eligibility in YouTube Studio`, "/monetization");
  return met.length ? `Numbers reached: ${met.map((t) => t.name).join(", ")}` : "No threshold reached yet";
}

export const HANDLERS: Record<string, Handler> = {
  "niche.discover": discover, "strategy.draft": ({ job }) => draftStrategy(job.channelId!),
  "competitors.sync": syncCompetitors, "competitors.report": competitorReport,
  "ideas.generate": async ({ job }) => `${(await generateIdeas(job.channelId!, job.payload as IdeaRequest)).length} ideas added`,
  "calendar.fill": fillCalendar, "topics.daily": dailyTopics,
  "calendar.weekly": (c) => fillCalendar({ ...c, job: { ...c.job, payload: { days: 30, longPerWeek: 1, shortsPerWeek: 1, start: isoDay(new Date()) } } }),
  "prepare.next": prepareNext, reminders, "monetization.scan": monetizationScan,
  "script.generate": generateScript, "script.factcheck": factCheck, render, "thumbnails.generate": generateThumbnails, "seo.generate": generateSeo,
  "compliance.run": runCompliance, "policy.check": checkPolicies, "publish.upload": upload, "publish.status": checkStatus,
  "analytics.sync": syncAnalytics, "report.weekly": performanceReport(7), "report.monthly": performanceReport(30), "sponsor.research": researchSponsor,
};
export const JOB_NAMES: Record<string, string> = {
  "niche.discover": "Niche research", "strategy.draft": "Channel strategy", "ideas.generate": "Ideas", "calendar.fill": "Calendar plan", "script.generate": "Script", "script.factcheck": "Fact check", render: "Video render",
  "thumbnails.generate": "Thumbnails", "seo.generate": "Titles and description", "compliance.run": "Pre-publication check", "publish.upload": "YouTube upload", "publish.status": "YouTube status check", "sponsor.research": "Sponsor research",
  ...Object.fromEntries(Object.entries(WORKFLOWS).map(([k, w]) => [k, w.name])),
};
export async function onJobFailed(job: Job, error: string) {
  if (job.type === "publish.upload") await uploadFailed(job, error);
  await record({ channelId: job.channelId, itemId: job.itemId, actor: "Automation", action: "failed", summary: `${JOB_NAMES[job.type] ?? job.type} failed: ${error}`.slice(0, 500) });
  await notify(job.channelId, `${JOB_NAMES[job.type] ?? job.type} failed`, "/automation#jobs");
}
