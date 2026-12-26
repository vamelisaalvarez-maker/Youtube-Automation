import { and, asc, eq, inArray, isNull, lte } from "drizzle-orm";
import { db, schema } from "@/db";
import { notify, record } from "@/lib/activity";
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
import { matchBroll } from "./studio/broll";
import { directStoryboard } from "./studio/direction";
import { generateClip } from "./studio/generate";
import { recheck } from "./studio/qc";
import { findShorts } from "./studio/shorts";
import { writeHooks } from "./studio/story";
import { generateThumbnails } from "./thumbnails";
import { JOB_NAMES, nextRun, runWorkflow } from "./workflows";

/** Starts due workflows. Missed runs collapse into one, and each run is claimed once even with several workers. */
export async function tick(now = new Date()) {
  const s = schema.schedules;
  for (const row of await db.select().from(s).where(and(eq(s.enabled, true), lte(s.nextRunAt, now)))) {
    const claimed = await db.update(s).set({ nextRunAt: nextRun(row.cron, row.timezone, now), lastRunAt: now }).where(and(eq(s.id, row.id), eq(s.nextRunAt, row.nextRunAt!))).returning();
    if (claimed.length) await runWorkflow(row.channelId, row.type);
  }
}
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
  const met = tiers.filter((t) => t.numbersMet && !t.joined);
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
  "storyboard.direct": directStoryboard, "story.hooks": writeHooks, "clip.generate": generateClip, "broll.match": matchBroll, "shorts.find": findShorts, "qc.run": recheck,
};
export async function onJobFailed(job: Job, error: string) {
  if (job.type === "publish.upload") await uploadFailed(job, error);
  // A clip that never left this machine cost nothing, so its booked budget is released.
  if (job.type === "clip.generate") await db.update(schema.generations).set({ status: "failed", actualUsd: 0, error }).where(and(eq(schema.generations.id, String(job.payload.generationId)), eq(schema.generations.status, "queued")));
  await record({ channelId: job.channelId, itemId: job.itemId, actor: "Automation", action: "failed", summary: `${JOB_NAMES[job.type] ?? job.type} failed: ${error}`.slice(0, 500) });
  await notify(job.channelId, `${JOB_NAMES[job.type] ?? job.type} failed`, "/automation#jobs");
}
