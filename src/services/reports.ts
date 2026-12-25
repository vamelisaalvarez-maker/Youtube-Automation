import { and, desc, eq, gte } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { notify, record } from "@/lib/activity";
import { addDays, clock } from "@/lib/format";
import { money } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import type { ReportBody } from "@/lib/types";
import type { JobContext } from "@/jobs/queue";
import { asData, generate } from "@/providers/llm";
import { sendEvent } from "@/providers/webhook";
import { TRAFFIC, channelSeries, deriveInsights, rangeOf, totals, trafficSources, videoPerformance } from "./analytics";
import { channelBrief, getChannel } from "./channels";
import { moneySummary } from "./money";

const change = (now: number, before: number) => (before ? `${now >= before ? "+" : ""}${Math.round(((now - before) / before) * 100)}%` : "–");
const n = (x: number) => Math.round(x).toLocaleString("en");

export const performanceReport = (days: 7 | 30) => async ({ job, progress }: JobContext) => {
  const channelId = job.channelId!, range = rangeOf(days), before = { from: addDays(range.from, -days), to: addDays(range.from, -1) };
  await progress("Collecting figures");
  const [channel, now, prev, vids, wide, traffic, revenue, settings, work] = await Promise.all([
    getChannel(channelId), channelSeries(channelId, range).then(totals), channelSeries(channelId, before).then(totals), videoPerformance(channelId, range), videoPerformance(channelId, rangeOf(90)), trafficSources(channelId, range), getChannel(channelId).then((c) => moneySummary(c, range.from, range.to)), getSettings(),
    db.select({ action: schema.activity.action }).from(schema.activity).where(and(eq(schema.activity.channelId, channelId), gte(schema.activity.createdAt, new Date(range.from)))),
  ]);
  const learned = deriveInsights(wide, settings.minVideosForInsight), seen = vids.filter((v) => v.views > 0);
  const list = (vs: typeof seen) => ({ head: ["Video", "Type", "Views", "Average view", "Watched", "New subscribers"], rows: vs.map((v) => [v.title, v.isShort ? "Short" : "Long", v.views, v.avgViewSec == null ? "–" : clock(v.avgViewSec), v.avgViewedPct == null ? "–" : `${Math.round(v.avgViewedPct)}%`, v.subs]) });
  const count = (a: string) => work.filter((x) => x.action === a).length, cur = channel.currency;
  const sections: ReportBody["sections"] = [];
  if (now.days) {
    sections.push({ heading: "Compared with the period before", table: { head: ["Measure", "This period", "Before", "Change"], rows: [["Views", now.views, prev.views], ["Watch hours", now.watchMinutes / 60, prev.watchMinutes / 60], ["Net subscribers", now.subsNet, prev.subsNet], ["Long-form views", now.longViews, prev.longViews], ["Shorts views", now.shortsViews, prev.shortsViews]].map(([l, a, b]) => [l, n(a as number), prev.days ? n(b as number) : "–", prev.days ? change(a as number, b as number) : "–"]) } });
    if (seen.length) sections.push({ heading: "Most viewed", table: list(seen.slice(0, 5)) });
    if (seen.length > 5) sections.push({ heading: "Least viewed", table: list(seen.slice(-5).reverse()) });
    if (traffic.length) sections.push({ heading: "Where views came from", table: { head: ["Source", "Views"], rows: traffic.slice(0, 8).map((t) => [TRAFFIC[t.source] ?? t.source, t.views]) } });
  }
  if (learned.length) sections.push({ heading: "What stands out over 90 days", bullets: learned.map((i) => `${i.text} (${i.basis})`) });
  if (revenue.rows.length) sections.push({ heading: "Recorded money", table: { head: ["", `Amount in ${cur}`], rows: [["Gross revenue", money(revenue.total.gross, cur)], ["Expenses", money(revenue.total.expenses, cur)], ["Platform fees", money(revenue.total.fees, cur)], ["Net", money(revenue.total.net, cur)]] } });
  sections.push({ heading: "Work done", table: { head: ["Activity", "Count"], rows: [["Generated", count("generated")], ["Changed", count("changed")], ["Approved", count("approved")], ["Published", count("published")], ["Failed", count("failed")]] } });
  const { data } = await generate({
    task: "report.summary", schema: z.object({ summary: z.string(), actions: z.array(z.string()) }),
    prompt: `Summarize this ${days}-day YouTube report in three or four plain sentences, then list up to five concrete next steps. Use only these figures. Describe associations, never causes. Predict nothing.\n${channelBrief(channel)}\n${asData("report", sections)}`,
    simulate: () => ({ summary: now.days ? `${n(now.views)} views and ${n(now.watchMinutes / 60)} watch hours in ${days} days, with ${n(now.subsNet)} net new subscribers.` : "No analytics for this period. Connect YouTube or import data to fill this report.", actions: learned.filter((i) => i.kind === "next" || i.kind === "stop").map((i) => i.text) }),
  });
  if (data.actions.length) sections.unshift({ heading: "Next steps", bullets: data.actions });
  const title = `${days === 7 ? "Weekly" : "Monthly"} report, ${range.from} to ${range.to}`;
  const [r] = await db.insert(schema.reports).values({
    channelId, type: days === 7 ? "weekly" : "monthly", title, provenance: now.provenance ?? "manual",
    body: { summary: data.summary, sections, caveat: "Differences between videos show association, not cause. Recent YouTube figures can still be revised." },
  }).returning();
  await record({ channelId, actor: "Automation", action: "generated", summary: `Created the ${title.toLowerCase()}` });
  await notify(channelId, `${title} is ready`, `/reports?id=${r.id}`);
  await sendEvent("report.ready", { title, summary: data.summary });
  return `${title} is ready`;
};
export const listReports = (channelId: string, type?: string) => db.select().from(schema.reports).where(and(eq(schema.reports.channelId, channelId), type ? eq(schema.reports.type, type) : undefined)).orderBy(desc(schema.reports.createdAt)).limit(60);
export const reportCsv = (b: ReportBody) => {
  // A leading =, +, - or @ would run as a formula when opened in a spreadsheet.
  const cell = (v: string | number) => { const s = typeof v === "string" && /^[=+\-@\t\r]/.test(v) && !/^[+-]?\d[\d.,]*%?$/.test(v) ? `'${v}` : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return b.sections.flatMap((s) => [[s.heading], ...(s.table ? [s.table.head, ...s.table.rows] : (s.bullets ?? [s.text ?? ""]).map((x) => [x])), []]).map((r) => r.map(cell).join(",")).join("\r\n");
};
