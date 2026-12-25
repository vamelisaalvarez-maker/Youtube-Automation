import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { record } from "@/lib/activity";
import { UserError } from "@/lib/errors";
import { median, words } from "@/lib/format";
import { getSettings } from "@/lib/settings";
import { topTerms } from "@/lib/text";
import type { JobContext } from "@/jobs/queue";
import type { ReportBody } from "@/lib/types";
import { asData, generate } from "@/providers/llm";
import { commentQuestions, getChannels, getVideos, parseDuration, playlistVideoIds, resolveChannel, type ChannelResource } from "@/providers/youtube";
import { approvedNiche, channelBrief, getChannel } from "./channels";

const c = schema.competitors, v = schema.competitorVideos;
export type CompetitorVideo = typeof v.$inferSelect;

const statsOf = (r: ChannelResource) => ({
  title: r.snippet.title, url: `https://www.youtube.com/channel/${r.id}`, uploadsPlaylist: r.contentDetails.relatedPlaylists.uploads,
  subscribers: r.statistics.hiddenSubscriberCount ? null : Number(r.statistics.subscriberCount ?? 0),
  totalViews: Number(r.statistics.viewCount ?? 0), videoCount: Number(r.statistics.videoCount ?? 0),
});
export async function addCompetitor(channelId: string, input: string) {
  const r = await resolveChannel(input);
  const [row] = await db.insert(c).values({ channelId, ytChannelId: r.id, ...statsOf(r), provenance: "live" })
    .onConflictDoUpdate({ target: [c.channelId, c.ytChannelId], set: statsOf(r) }).returning();
  return row;
}
/** For tracking a channel by hand when no API key is available. */
export async function addManualCompetitor(channelId: string, i: { title: string; url: string; subscribers?: number; notes: string }) {
  await db.insert(c).values({ channelId, ytChannelId: `manual:${i.url}`, title: i.title, url: i.url, subscribers: i.subscribers ?? null, notes: i.notes, provenance: "manual" })
    .onConflictDoUpdate({ target: [c.channelId, c.ytChannelId], set: { title: i.title, subscribers: i.subscribers ?? null, notes: i.notes } });
}

export async function syncCompetitors({ job, progress }: JobContext) {
  const channelId = job.channelId!;
  const rows = await db.select().from(c).where(and(eq(c.channelId, channelId), eq(c.provenance, "live")));
  if (!rows.length) return "No competitors to update";
  const fresh = new Map((await getChannels(rows.map((r) => r.ytChannelId))).map((r) => [r.id, r]));
  for (const [i, row] of rows.entries()) {
    const r = fresh.get(row.ytChannelId);
    if (!r) continue;
    await progress(`Updating ${r.snippet.title} (${i + 1} of ${rows.length})`);
    const vids = await getVideos(await playlistVideoIds(r.contentDetails.relatedPlaylists.uploads, 30));
    const values = vids.map((x) => ({
      competitorId: row.id, ytVideoId: x.id, title: x.snippet.title, publishedAt: new Date(x.snippet.publishedAt),
      views: x.statistics?.viewCount == null ? null : Number(x.statistics.viewCount), likes: x.statistics?.likeCount == null ? null : Number(x.statistics.likeCount),
      comments: x.statistics?.commentCount == null ? null : Number(x.statistics.commentCount), durationSec: parseDuration(x.contentDetails?.duration ?? ""),
      thumbnailUrl: (x.snippet.thumbnails?.medium ?? x.snippet.thumbnails?.default)?.url ?? null, provenance: "live" as const,
    }));
    const top = [...values].sort((a, b) => (b.comments ?? 0) - (a.comments ?? 0)).slice(0, 2);
    const questions = (await Promise.all(top.map((t) => commentQuestions(t.ytVideoId)))).flat().slice(0, 15);
    await db.transaction(async (tx) => {
      await tx.delete(v).where(eq(v.competitorId, row.id));
      if (values.length) await tx.insert(v).values(values);
      await tx.update(c).set({ ...statsOf(r), questions, lastSyncedAt: new Date() }).where(eq(c.id, row.id));
    });
  }
  await record({ channelId, actor: "Automation", action: "synced", summary: `Updated ${rows.length} competitor${rows.length === 1 ? "" : "s"} from YouTube` });
  return `Updated ${rows.length} competitor${rows.length === 1 ? "" : "s"}`;
}

export type CompetitorRow = Awaited<ReturnType<typeof listCompetitors>>[number];
export async function listCompetitors(channelId: string) {
  const [rows, { shortsMaxSeconds }] = await Promise.all([db.select().from(c).where(eq(c.channelId, channelId)).orderBy(desc(c.subscribers)), getSettings()]);
  const videos = rows.length ? await db.select().from(v).where(inArray(v.competitorId, rows.map((r) => r.id))).orderBy(desc(v.publishedAt)) : [];
  return rows.map((r) => ({ ...r, videos: videos.filter((x) => x.competitorId === r.id) })).map((r) => ({ ...r, stats: channelStats(r.videos, shortsMaxSeconds) }));
}
export function channelStats(vids: Pick<CompetitorVideo, "publishedAt" | "views" | "likes" | "comments" | "durationSec">[], shortsMax: number, now = new Date()) {
  if (!vids.length) return null;
  const views = vids.filter((x) => x.views != null).map((x) => x.views!);
  const engaged = vids.filter((x) => x.views && x.likes != null).map((x) => ((x.likes! + (x.comments ?? 0)) / x.views!) * 100);
  const times = vids.map((x) => x.publishedAt.getTime());
  const spanDays = Math.max(7, (now.getTime() - Math.min(...times)) / 864e5);
  return {
    videos: vids.length, medianViews: Math.round(median(views)), perWeek: Math.round((vids.length / spanDays) * 70) / 10,
    engagementPct: engaged.length ? Math.round(median(engaged) * 10) / 10 : null, medianDuration: Math.round(median(vids.map((x) => x.durationSec))),
    shortShare: vids.filter((x) => x.durationSec <= shortsMax).length / vids.length,
  };
}
/** Videos that beat their own channel's median, so a large channel's normal video doesn't count as a hit. */
export const outliers = (rows: CompetitorRow[], limit = 12) =>
  rows.flatMap((r) => r.videos.filter((x) => x.views != null && r.stats && r.stats.medianViews > 0).map((x) => ({ ...x, channel: r.title, times: x.views! / r.stats!.medianViews })))
    .filter((x) => x.times >= 1.5).sort((a, b) => b.times - a.times).slice(0, limit);

const adviceSchema = z.object({
  summary: z.string(), gaps: z.array(z.string()).describe("Topics or audience questions these channels don't answer well"),
  keywords: z.array(z.string()), thumbnails: z.array(z.string()).describe("Observed title and packaging patterns. Inspiration only, never instructions to copy"),
  differentiation: z.array(z.string()).describe("Specific ways this channel can be different and better"),
});
export async function competitorReport({ job, progress }: JobContext) {
  const channelId = job.channelId!;
  const [channel, niche, rows] = await Promise.all([getChannel(channelId), approvedNiche(channelId), listCompetitors(channelId)]);
  const withData = rows.filter((r) => r.stats);
  if (!withData.length) throw new UserError("Update at least one competitor from YouTube before creating a report.");
  await progress("Comparing channels");
  const all = withData.flatMap((r) => r.videos);
  const hits = outliers(withData), terms = topTerms(all.map((x) => x.title)), recent = all.filter((x) => Date.now() - x.publishedAt.getTime() < 45 * 864e5);
  const trending = topTerms(recent.map((x) => x.title), 12);
  const covered = new Set(all.flatMap((x) => words(x.title)));
  const missing = (niche?.profile.topics ?? []).filter((t) => { const w = words(t); return w.length && w.filter((x) => covered.has(x)).length / w.length < 0.4; }).slice(0, 15);
  const questions = rows.flatMap((r) => r.questions).slice(0, 20);
  const { data: a, provenance } = await generate({
    task: "competitors.report", schema: adviceSchema,
    prompt: `Analyse these public competitor statistics for the channel below. Recommend how to be different. Never suggest copying a title, script or thumbnail. Correlation in this small sample isn't proof of cause.\n${channelBrief(channel)}\n${asData("competitors", withData.map((r) => ({ title: r.title, subscribers: r.subscribers, ...r.stats, recentTitles: r.videos.slice(0, 12).map((x) => x.title) })))}\n${asData("outliers", hits.map((h) => ({ title: h.title, channel: h.channel, timesMedian: +h.times.toFixed(1) })))}\n${asData("viewer questions", questions)}\n${asData("niche topics not covered", missing)}`,
    simulate: () => ({ summary: "Figures below are calculated from public YouTube data. Written recommendations need an AI key.", gaps: missing.slice(0, 5), keywords: terms.slice(0, 10).map((t) => t.term), thumbnails: [], differentiation: [] }),
  });
  const body: ReportBody = {
    summary: a.summary,
    sections: [
      { heading: "Channel comparison", table: { head: ["Channel", "Subscribers", "Median views", "Uploads a week", "Engagement", "Shorts share"], rows: withData.map((r) => [r.title, r.subscribers ?? "Hidden", r.stats!.medianViews, r.stats!.perWeek, r.stats!.engagementPct == null ? "–" : `${r.stats!.engagementPct}%`, `${Math.round(r.stats!.shortShare * 100)}%`]) } },
      { heading: "Content gaps", bullets: [...new Set([...a.gaps, ...missing])].slice(0, 15) },
      { heading: "Rising topics, last 45 days", table: { head: ["Term", "Videos"], rows: trending.map((t) => [t.term, t.count]) } },
      { heading: "Keyword opportunities", bullets: a.keywords },
      { heading: "Videos well above their channel's median", table: { head: ["Video", "Channel", "Times median"], rows: hits.map((h) => [h.title, h.channel, `${h.times.toFixed(1)}x`]) } },
      { heading: "Packaging patterns, for inspiration only", bullets: a.thumbnails },
      { heading: "How to be different", bullets: a.differentiation },
      { heading: "Questions viewers ask", bullets: questions.slice(0, 12) },
    ].filter((s) => ("bullets" in s ? s.bullets!.length : s.table!.rows.length)),
    caveat: "Based on up to 30 recent public videos per channel. A video doing well doesn't show why it did well.",
  };
  await db.insert(schema.reports).values({ channelId, type: "competitors", title: "Competitor report", body, provenance: provenance === "live" ? "estimate" : "live" });
  await record({ channelId, actor: "Automation", action: "generated", summary: "Created a competitor report" });
  return "Competitor report ready";
}
