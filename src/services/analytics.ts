import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Provenance } from "@/db/schema";
import { record } from "@/lib/activity";
import { UserError, errorText } from "@/lib/errors";
import { addDays, isoDay, median } from "@/lib/format";
import { log } from "@/lib/log";
import { getSettings } from "@/lib/settings";
import type { JobContext } from "@/jobs/queue";
import { accessToken, getChannels, getConnection, getVideos, parseDuration, playlistVideoIds, report } from "@/providers/youtube";

const cd = schema.channelDaily, vd = schema.videoDaily, td = schema.trafficDaily, yv = schema.ytVideos;
export type Range = { from: string; to: string };
export const rangeOf = (days: number, now = new Date()): Range => ({ from: addDays(isoDay(now), -days), to: addDays(isoDay(now), -1) });
export const TRAFFIC: Record<string, string> = {
  YT_SEARCH: "YouTube search", SUBSCRIBER: "Home and subscriptions", RELATED_VIDEO: "Suggested videos", EXT_URL: "Other websites", SHORTS: "Shorts feed", YT_CHANNEL: "Channel pages",
  NO_LINK_OTHER: "Direct or unknown", NO_LINK_EMBEDDED: "Embedded players", PLAYLIST: "Playlists", NOTIFICATION: "Notifications", YT_OTHER_PAGE: "Other YouTube pages", END_SCREEN: "End screens", HASHTAGS: "Hashtag pages",
};

/** Pulls the last 90 days again each time, because YouTube revises recent figures. */
export async function syncAnalytics({ job, progress }: JobContext) {
  const channelId = job.channelId!;
  const conn = await getConnection(channelId);
  if (!conn) throw new UserError("Connect this channel to YouTube first, or import a CSV from YouTube Studio.");
  const bearer = await accessToken(channelId);
  const { from, to } = rangeOf(90);
  const base = { startDate: from, endDate: to };
  const num = (r: Record<string, string | number>, k: string) => Number(r[k] ?? 0);
  await progress("Reading channel totals");
  const metrics = "views,estimatedMinutesWatched,likes,comments,shares,subscribersGained";
  const [days, types, traffic, [me]] = await Promise.all([
    report(bearer, { ...base, dimensions: "day", metrics: `${metrics},subscribersLost`, sort: "day" }),
    report(bearer, { ...base, dimensions: "day,creatorContentType", metrics: "views", sort: "day" }),
    report(bearer, { ...base, dimensions: "day,insightTrafficSourceType", metrics: "views", sort: "day" }),
    getChannels([conn.ytChannelId], bearer),
  ]);
  const shorts = new Map(types.filter((r) => /shorts/i.test(String(r.creatorContentType))).map((r) => [r.day, num(r, "views")]));
  await progress("Reading videos");
  const ids = conn.uploadsPlaylist ? await playlistVideoIds(conn.uploadsPlaylist, 200, bearer) : [];
  const [vids, { shortsMaxSeconds }, published] = await Promise.all([
    getVideos(ids, bearer), getSettings(),
    db.select({ itemId: schema.publications.itemId, yt: schema.publications.ytVideoId, brief: schema.items.brief, format: schema.items.format }).from(schema.publications)
      .innerJoin(schema.items, eq(schema.items.id, schema.publications.itemId)).where(eq(schema.items.channelId, channelId)),
  ]);
  const mine = new Map(published.map((p) => [p.yt, p]));
  await db.transaction(async (tx) => {
    // Simulated rows never mix with live ones.
    for (const t of [cd, vd, td, yv]) await tx.delete(t).where(and(eq(t.channelId, channelId), eq(t.provenance, "simulated")));
    for (const r of days) {
      const row = { channelId, day: String(r.day), views: num(r, "views"), watchMinutes: num(r, "estimatedMinutesWatched"), likes: num(r, "likes"), comments: num(r, "comments"), shares: num(r, "shares"), subsGained: num(r, "subscribersGained"), subsLost: num(r, "subscribersLost"), shortsViews: shorts.get(r.day) ?? 0, provenance: "live" as const };
      await tx.insert(cd).values(row).onConflictDoUpdate({ target: [cd.channelId, cd.day], set: row });
    }
    await tx.delete(td).where(and(eq(td.channelId, channelId), gte(td.day, from)));
    if (traffic.length) await tx.insert(td).values(traffic.map((r) => ({ channelId, day: String(r.day), source: String(r.insightTrafficSourceType), views: num(r, "views"), provenance: "live" as const })));
    for (const x of vids) {
      const own = mine.get(x.id), durationSec = parseDuration(x.contentDetails?.duration ?? "");
      const row = { title: x.snippet.title, durationSec, isShort: own ? own.format === "short" : durationSec <= shortsMaxSeconds, itemId: own?.itemId ?? null, topic: own?.brief.pillar ?? "", provenance: "live" as const };
      await tx.insert(yv).values({ channelId, ytVideoId: x.id, publishedAt: new Date(x.snippet.publishedAt), ...row }).onConflictDoUpdate({ target: [yv.channelId, yv.ytVideoId], set: row });
    }
    await tx.update(schema.youtubeConnections).set({ subscribers: Number(me?.statistics.subscriberCount ?? conn.subscribers ?? 0), totalViews: Number(me?.statistics.viewCount ?? conn.totalViews ?? 0), lastSyncedAt: new Date(), status: "connected", lastError: null }).where(eq(schema.youtubeConnections.channelId, channelId));
  });
  // The day+video report needs a video filter, so each recent video is read separately.
  const recent = vids.slice(0, 50);
  const skipped: string[] = [];
  for (const [i, x] of recent.entries()) {
    await progress(`Reading video ${i + 1} of ${recent.length}`);
    try {
      const [rows, curve] = await Promise.all([
        report(bearer, { ...base, dimensions: "day", metrics, filters: `video==${x.id}`, sort: "day" }),
        report(bearer, { startDate: x.snippet.publishedAt.slice(0, 10), endDate: to, dimensions: "elapsedVideoTimeRatio", metrics: "audienceWatchRatio", filters: `video==${x.id}` }),
      ]);
      for (const r of rows) {
        const row = { channelId, ytVideoId: x.id, day: String(r.day), views: num(r, "views"), watchMinutes: num(r, "estimatedMinutesWatched"), likes: num(r, "likes"), comments: num(r, "comments"), shares: num(r, "shares"), subsGained: num(r, "subscribersGained"), provenance: "live" as const };
        await db.insert(vd).values(row).onConflictDoUpdate({ target: [vd.channelId, vd.ytVideoId, vd.day], set: row });
      }
      if (curve.length) await db.update(yv).set({ retention: curve.map((r) => ({ at: num(r, "elapsedVideoTimeRatio"), ratio: num(r, "audienceWatchRatio") })) }).where(and(eq(yv.channelId, channelId), eq(yv.ytVideoId, x.id)));
    } catch (e) {
      skipped.push(x.snippet.title);
      log.warn("video analytics skipped", { video: x.id, error: errorText(e) });
    }
  }
  const note = skipped.length ? ` Details for ${skipped.length} videos could not be read.` : "";
  await record({ channelId, actor: "Automation", action: "synced", summary: `Synced YouTube analytics for ${days.length} days and ${vids.length} videos.${note}` });
  return `Synced ${days.length} days and ${vids.length} videos.${note}`;
}

// ---------- CSV import from YouTube Studio ----------
export function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch; }
    else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && s[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some(Boolean)) rows.push(row); row = []; }
    else cell += ch;
  }
  row.push(cell);
  if (row.some(Boolean)) rows.push(row);
  return rows;
}
/** Adds thumbnail impressions and click-through rate, which the Analytics API doesn't provide. */
export async function importStudioCsv(channelId: string, text: string) {
  const [head, ...rows] = parseCsv(text);
  const col = (re: RegExp) => head?.findIndex((h) => re.test(h)) ?? -1;
  const id = col(/^(content|video)$/i), title = col(/title/i), pub = col(/publish time/i), dur = col(/duration \(sec|^duration$/i), imp = col(/^impressions$/i), ctr = col(/click-through/i);
  if (id < 0 || imp < 0 || ctr < 0) throw new UserError('This file needs the columns "Content", "Impressions" and "Impressions click-through rate (%)". In YouTube Studio open Analytics, Advanced mode, the Content tab, then export as CSV.');
  const { shortsMaxSeconds } = await getSettings();
  const n = (v?: string) => { const x = Number((v ?? "").replace(/[,%\s]/g, "")); return Number.isFinite(x) ? x : 0; };
  let count = 0;
  for (const r of rows) {
    const ytVideoId = r[id]?.trim();
    if (!/^[\w-]{11}$/.test(ytVideoId ?? "")) continue; // the "Total" row
    const published = new Date(r[pub] ?? "");
    const durationSec = n(r[dur]);
    const set = { impressions: n(r[imp]), ctr: n(r[ctr]) };
    await db.insert(yv).values({ channelId, ytVideoId, title: r[title] || ytVideoId, publishedAt: isNaN(+published) ? new Date() : published, durationSec, isShort: durationSec > 0 && durationSec <= shortsMaxSeconds, provenance: "manual", ...set })
      .onConflictDoUpdate({ target: [yv.channelId, yv.ytVideoId], set });
    count++;
  }
  if (!count) throw new UserError("No videos were found in this file.");
  return count;
}

// ---------- reading ----------
export type VideoPerf = {
  ytVideoId: string; itemId: string | null; title: string; publishedAt: Date; durationSec: number; isShort: boolean; topic: string; retention: { at: number; ratio: number }[] | null;
  impressions: number | null; ctr: number | null; provenance: Provenance; views: number; watchMinutes: number; engagements: number; subs: number;
  avgViewSec: number | null; avgViewedPct: number | null;
};
export async function videoPerformance(channelId: string, r: Range): Promise<VideoPerf[]> {
  const sums = db.select({
    id: vd.ytVideoId, views: sql<number>`sum(${vd.views})::int`.as("views"), minutes: sql<number>`sum(${vd.watchMinutes})::float`.as("minutes"),
    eng: sql<number>`sum(${vd.likes} + ${vd.comments} + ${vd.shares})::int`.as("eng"), subs: sql<number>`sum(${vd.subsGained})::int`.as("subs"),
  }).from(vd).where(and(eq(vd.channelId, channelId), gte(vd.day, r.from), lte(vd.day, r.to))).groupBy(vd.ytVideoId).as("sums");
  const rows = await db.select().from(yv).leftJoin(sums, eq(sums.id, yv.ytVideoId)).where(eq(yv.channelId, channelId));
  return rows.map(({ yt_videos: v, sums: m }) => {
    const views = m?.views ?? 0, watchMinutes = m?.minutes ?? 0, avg = views ? (watchMinutes * 60) / views : null;
    return { ...v, views, watchMinutes, engagements: m?.eng ?? 0, subs: m?.subs ?? 0, avgViewSec: avg, avgViewedPct: avg != null && v.durationSec ? (avg / v.durationSec) * 100 : null };
  }).sort((a, b) => b.views - a.views);
}
export async function channelSeries(channelId: string, r: Range) {
  return db.select().from(cd).where(and(eq(cd.channelId, channelId), gte(cd.day, r.from), lte(cd.day, r.to))).orderBy(cd.day);
}
export async function trafficSources(channelId: string, r: Range) {
  return db.select({ source: td.source, views: sql<number>`sum(${td.views})::int` }).from(td).where(and(eq(td.channelId, channelId), gte(td.day, r.from), lte(td.day, r.to))).groupBy(td.source).orderBy(desc(sql`sum(${td.views})`));
}
export type Totals = ReturnType<typeof totals>;
export function totals(rows: (typeof cd.$inferSelect)[]) {
  const add = (f: (r: (typeof rows)[number]) => number) => rows.reduce((n, r) => n + f(r), 0);
  const views = add((r) => r.views), watchMinutes = add((r) => r.watchMinutes), engagements = add((r) => r.likes + r.comments + r.shares), shortsViews = add((r) => r.shortsViews);
  return {
    days: rows.length, views, watchMinutes, subsNet: add((r) => r.subsGained - r.subsLost), subsGained: add((r) => r.subsGained), shortsViews, longViews: views - shortsViews,
    avgViewSec: views ? (watchMinutes * 60) / views : null, engagementPct: views ? (engagements / views) * 100 : null, provenance: (rows[0]?.provenance ?? null) as Provenance | null,
  };
}

// ---------- insights ----------
export type Insight = { kind: "topics" | "retention" | "packaging" | "subscribers" | "format" | "stop" | "next"; text: string; basis: string };
/** Every statement compares medians, needs a minimum sample, and says "associated with", because none of this proves cause. */
export function deriveInsights(videos: VideoPerf[], min: number): Insight[] {
  const seen = videos.filter((v) => v.views > 0);
  const out: Insight[] = [];
  if (seen.length < min) return out;
  const x = (n: number) => `${n.toFixed(1)}x`;
  for (const [isShort, label] of [[false, "long-form videos"], [true, "Shorts"]] as const) {
    const group = seen.filter((v) => v.isShort === isShort);
    if (group.length < min) continue;
    const mid = median(group.map((v) => v.views));
    const topics = new Map<string, VideoPerf[]>();
    for (const v of group) if (v.topic) topics.set(v.topic, [...(topics.get(v.topic) ?? []), v]);
    const ranked = [...topics].filter(([, vs]) => vs.length >= min).map(([topic, vs]) => ({ topic, n: vs.length, ratio: mid ? median(vs.map((v) => v.views)) / mid : 0 })).sort((a, b) => b.ratio - a.ratio);
    const best = ranked[0], worst = ranked.at(-1);
    if (best && best.ratio >= 1.2) {
      out.push({ kind: "topics", text: `"${best.topic}" is associated with ${x(best.ratio)} the median views of your ${label}.`, basis: `${best.n} of ${group.length} ${label}` });
      out.push({ kind: "next", text: `Make another ${isShort ? "Short" : "video"} on "${best.topic}", with a new angle.`, basis: "Follows from the topic comparison" });
    }
    if (worst && worst !== best && worst.ratio <= 0.6) out.push({ kind: "stop", text: `"${worst.topic}" gets ${x(worst.ratio)} the median views of your ${label}. Consider pausing it or trying a different format.`, basis: `${worst.n} of ${group.length} ${label}` });
    const kept = group.filter((v) => v.avgViewedPct != null);
    if (kept.length >= min * 2) {
      const len = median(kept.map((v) => v.durationSec)), a = kept.filter((v) => v.durationSec <= len), b = kept.filter((v) => v.durationSec > len);
      if (a.length >= min && b.length >= min) {
        const pa = median(a.map((v) => v.avgViewedPct!)), pb = median(b.map((v) => v.avgViewedPct!));
        if (Math.abs(pa - pb) >= 5) out.push({ kind: "retention", text: `${pa > pb ? "Shorter" : "Longer"} ${label} are associated with better retention: ${Math.round(Math.max(pa, pb))}% watched on average, against ${Math.round(Math.min(pa, pb))}%.`, basis: `Split at ${Math.round(len / 6) / 10} minutes, ${kept.length} videos` });
      }
    }
    const withCtr = group.filter((v) => v.ctr != null && (v.impressions ?? 0) >= 100);
    if (withCtr.length >= min) {
      const m = median(withCtr.map((v) => v.ctr!)), top = [...withCtr].sort((p, q) => q.ctr! - p.ctr!)[0];
      if (top.ctr! >= m * 1.3) out.push({ kind: "packaging", text: `"${top.title}" has a ${top.ctr!.toFixed(1)}% click-through rate, against a median of ${m.toFixed(1)}%. Compare its title and thumbnail with the others.`, basis: `${withCtr.length} ${label} with imported impressions` });
    }
    const subs = group.filter((v) => v.views >= 100).map((v) => ({ v, per: (v.subs / v.views) * 1000 }));
    if (subs.length >= min) {
      const m = median(subs.map((s) => s.per)), top = subs.sort((p, q) => q.per - p.per)[0];
      if (top.per > 0 && top.per >= m * 1.5) out.push({ kind: "subscribers", text: `"${top.v.title}" gained ${top.per.toFixed(1)} subscribers per 1,000 views, against a median of ${m.toFixed(1)}.`, basis: `${subs.length} ${label} with at least 100 views` });
    }
  }
  const long = seen.filter((v) => !v.isShort), short = seen.filter((v) => v.isShort);
  if (long.length >= min && short.length >= min) {
    const share = (vs: VideoPerf[]) => { const w = vs.reduce((n, v) => n + v.views, 0); return w ? (vs.reduce((n, v) => n + v.subs, 0) / w) * 1000 : 0; };
    const l = share(long), s = share(short);
    if (Math.max(l, s) > 0) out.push({ kind: "format", text: `${l > s ? "Long-form videos" : "Shorts"} bring more subscribers for each 1,000 views: ${Math.max(l, s).toFixed(1)} against ${Math.min(l, s).toFixed(1)}.`, basis: `${long.length} long-form videos and ${short.length} Shorts` });
  }
  return out;
}
export async function insights(channelId: string, days: number) {
  const [vids, { minVideosForInsight }] = await Promise.all([videoPerformance(channelId, rangeOf(days)), getSettings()]);
  return deriveInsights(vids, minVideosForInsight);
}
