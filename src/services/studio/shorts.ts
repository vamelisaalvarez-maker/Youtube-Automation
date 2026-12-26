import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { planOf, type Plan } from "@/lib/cinema";
import { UserError } from "@/lib/errors";
import { PLACEHOLDER } from "@/lib/text";
import type { Scene, ScriptContent } from "@/lib/types";
import type { JobContext } from "@/jobs/queue";
import { getChannel, getItem } from "../channels";
import { latestScript } from "../scripts";
import { estimateTimeline, savePlan } from "./scenes";

const BACK = /\b(?:as (?:i|we) (?:said|saw|mentioned)|earlier|previous(?:ly)?|that'?s why|so now|the (?:last|first|other) one|these (?:three|four|five))\b/i, STARTS_MID = /^(?:and|but|so|also|then|this|that|these|those|it|they|he|she)\b/i;
export type Segment = Plan["shorts"][number];
/** Runs of whole scenes that make sense alone. The score is a rule of thumb about structure, not a forecast of views. */
export function findSegments(c: ScriptContent, speed = 1, max = 60): Segment[] {
  const tl = estimateTimeline(c.scenes, speed), out: Segment[] = [];
  for (let from = 0; from < c.scenes.length; from++) for (let to = from; to < c.scenes.length; to++) {
    const seconds = tl.clips[to].start + tl.clips[to].duration - tl.clips[from].start;
    if (seconds > max) break;
    const part = c.scenes.slice(from, to + 1), text = part.map((s) => s.narration).join(" "), first = part[0].narration.trim();
    if (seconds < 12 || !first || PLACEHOLDER.test(text)) continue;
    const good: string[] = [], cautions: string[] = [];
    let score = 40;
    const plus = (n: number, why: string) => { score += n; good.push(why); }, minus = (n: number, why: string) => { score -= n; cautions.push(why); };
    if (/\?/.test(first.split(/(?<=[.!?])\s/)[0]) || /^(?:why|how|what|most|never|stop|you|your)\b/i.test(first)) plus(15, "opens on a question or on the viewer");
    if (/\d/.test(text)) plus(10, "has a concrete number");
    if (part.some((s) => /example|insight|case/i.test(s.section)) || /\b(?:for example|for instance|I (?:tried|tested|found|worked))\b/i.test(text)) plus(12, "contains an example of your own");
    if (seconds >= 20 && seconds <= 45) plus(10, "a comfortable length");
    if (part.some((s) => s.assetId || s.layers?.length)) plus(6, "already has footage");
    if (STARTS_MID.test(first)) minus(18, "The first sentence leans on what came before. Rewrite it.");
    if (BACK.test(text)) minus(14, "It refers to another part of the video.");
    if (part.some((s) => /call|cta/i.test(s.section)) && part.length === 1) minus(25, "This is only the call to action.");
    if (/^(?:hi|hey|hello|welcome)\b/i.test(first)) minus(15, "It starts with a greeting.");
    out.push({ from, to, seconds: Math.round(seconds), score: Math.max(0, Math.min(100, score)), title: part[0].heading, why: good.length ? `It ${good.join(", ").replace(/^has|^opens|^contains|^a |^already/, (x) => (x === "a " ? "has a " : x))}.` : "It stands alone, but nothing marks it out.", cautions });
  }
  const best: Segment[] = [];
  for (const s of out.sort((a, b) => b.score - a.score || a.from - b.from)) if (best.length < 5 && !best.some((b) => s.from <= b.to && s.to >= b.from)) best.push(s);
  return best;
}
export async function findShorts({ job }: JobContext) {
  const channelId = job.channelId!, itemId = job.itemId!, [channel, item, script] = await Promise.all([getChannel(channelId), getItem(channelId, itemId), latestScript(itemId)]);
  if (!script) throw new UserError("Write the script first.");
  if (item.format === "short") throw new UserError("This is already a Short.");
  const shorts = findSegments(script.content, channel.brand.voiceSpeed);
  await savePlan(channelId, itemId, { shorts });
  return shorts.length ? `${shorts.length} parts could stand alone` : "No part of this script stands alone within a minute yet";
}
/** Starts a new vertical video from the chosen scenes. It gets its own script, checks and approvals. */
export async function createShort(channelId: string, itemId: string, n: number, actor: string) {
  const [item, script] = await Promise.all([getItem(channelId, itemId), latestScript(itemId)]), seg = planOf(item.plan).shorts[n];
  if (!seg || !script || seg.to >= script.content.scenes.length) throw new UserError("The script changed. Look for parts again.");
  const scenes: Scene[] = script.content.scenes.slice(seg.from, seg.to + 1).map((s, i) => ({ ...structuredClone(s), approved: null, matches: [], transition: i ? s.transition : "cut", graphics: (s.graphics ?? []).filter((g) => g.kind !== "subscribe") }));
  const plan = planOf(item.plan), content: ScriptContent = { ...structuredClone(script.content), scenes, hook: scenes[0].narration.split(/(?<=[.!?])\s/)[0] ?? "", needsFactCheck: true };
  return db.transaction(async (tx) => {
    const [short] = await tx.insert(schema.items).values({
      channelId, title: seg.title.slice(0, 95), format: "short", strategy: item.strategy, status: "script_draft", provenance: item.provenance, sourceItemId: itemId,
      brief: { ...item.brief, durationMinutes: Math.max(0.25, Math.round((seg.seconds / 60) * 100) / 100), hook: content.hook, talkingPoints: [seg.title] }, plan: { ...plan, shorts: [], hooks: [], fps: plan.fps === 24 || plan.fps === 25 ? 30 : plan.fps, resolution: "1080p" },
    }).returning();
    await tx.insert(schema.scripts).values({ itemId: short.id, version: 1, style: script.style, content, provenance: script.provenance });
    await tx.insert(schema.activity).values({ channelId, itemId: short.id, actor, action: "generated", summary: `Started a Short from "${item.title}"` });
    return short;
  });
}
export const shortsOf = (itemId: string) => db.select({ id: schema.items.id, title: schema.items.title, status: schema.items.status }).from(schema.items).where(eq(schema.items.sourceItemId, itemId));
