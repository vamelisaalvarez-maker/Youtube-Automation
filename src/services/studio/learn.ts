import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { HOOKS, PRESETS, planOf } from "@/lib/cinema";
import { median } from "@/lib/format";
import { getSettings } from "@/lib/settings";
import { rangeOf, videoPerformance, type VideoPerf } from "../analytics";

/** Share of the audience still there after about 30 seconds, from YouTube's own retention curve. */
export function heldAt30(v: Pick<VideoPerf, "retention" | "durationSec">) {
  if (!v.retention?.length || !v.durationSec) return null;
  const at = Math.min(0.95, 30 / v.durationSec), p = v.retention.reduce((a, b) => (Math.abs(b.at - at) < Math.abs(a.at - at) ? b : a));
  return Math.round(p.ratio * 100);
}
export type Lesson = { what: string; label: string; n: number; held: number | null; viewed: number | null };
type Row = { hookType: string | null; preset: string; perf: VideoPerf };
/** Medians of finished videos by one production choice. Small groups are dropped, because one lucky video proves nothing. */
export function compareChoices(rows: Row[], min: number): Lesson[] {
  const out: Lesson[] = [];
  for (const [what, key, name] of [["Opening", (r: Row) => r.hookType, (k: string) => HOOKS[k as keyof typeof HOOKS]?.[0] ?? k], ["Style", (r: Row) => r.preset, (k: string) => PRESETS[k]?.name ?? "Custom"]] as const) {
    const groups = new Map<string, VideoPerf[]>();
    for (const r of rows) { const k = key(r); if (k && r.perf.views > 0) groups.set(k, [...(groups.get(k) ?? []), r.perf]); }
    for (const [k, v] of groups) {
      if (v.length < min) continue;
      const mid = (xs: (number | null)[]) => { const y = xs.filter((x): x is number => x != null); return y.length >= min ? Math.round(median(y)) : null; };
      out.push({ what, label: name(k), n: v.length, held: mid(v.map(heldAt30)), viewed: mid(v.map((x) => x.avgViewedPct)) });
    }
  }
  return out.sort((a, b) => a.what.localeCompare(b.what) || (b.held ?? b.viewed ?? 0) - (a.held ?? a.viewed ?? 0));
}
export async function lessons(channelId: string) {
  const [perf, items, { minVideosForInsight }] = await Promise.all([videoPerformance(channelId, rangeOf(90)), db.select({ id: schema.items.id, plan: schema.items.plan }).from(schema.items).where(eq(schema.items.channelId, channelId)), getSettings()]);
  const plans = new Map(items.map((i) => [i.id, planOf(i.plan)]));
  // Only real figures count. Demo data must never steer a decision.
  const rows = perf.filter((p) => p.provenance !== "simulated" && p.itemId && plans.has(p.itemId)).map((p): Row => ({ hookType: plans.get(p.itemId!)!.hookType, preset: plans.get(p.itemId!)!.preset, perf: p }));
  return { measured: rows.filter((r) => r.perf.views > 0).length, min: minVideosForInsight, lessons: compareChoices(rows, minVideosForInsight) };
}
