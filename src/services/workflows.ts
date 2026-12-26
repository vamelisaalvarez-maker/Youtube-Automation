import { CronExpressionParser } from "cron-parser";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { enqueue } from "@/jobs/queue";
import { record } from "@/lib/activity";
import { UserError } from "@/lib/errors";

/** Names, schedules and starting of background work. The code that does the work is in automation.ts, which only the worker loads. */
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
export const runWorkflow = (channelId: string, type: string, requestedBy?: string) => {
  if (!WORKFLOWS[type]) throw new UserError("Unknown workflow.");
  return enqueue({ type, channelId, dedupeKey: `${type}:${channelId}`, requestedBy });
};

export const JOB_NAMES: Record<string, string> = {
  "niche.discover": "Niche research", "strategy.draft": "Channel strategy", "ideas.generate": "Ideas", "calendar.fill": "Calendar plan", "script.generate": "Script", "script.factcheck": "Fact check", render: "Video render",
  "thumbnails.generate": "Thumbnails", "seo.generate": "Titles and description", "compliance.run": "Pre-publication check", "publish.upload": "YouTube upload", "publish.status": "YouTube status check", "sponsor.research": "Sponsor research",
  "storyboard.direct": "Shot direction", "story.hooks": "Openings", "clip.generate": "Video clip", "broll.match": "Footage suggestions", "shorts.find": "Shorts search", "qc.run": "Quality check",
  ...Object.fromEntries(Object.entries(WORKFLOWS).map(([k, w]) => [k, w.name])),
};
