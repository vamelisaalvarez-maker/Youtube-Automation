import { z } from "zod";
import { HOOKS, planOf, type HookType, type Plan } from "@/lib/cinema";
import { record } from "@/lib/activity";
import { UserError } from "@/lib/errors";
import { PLACEHOLDER, wordCount } from "@/lib/text";
import type { ScriptContent } from "@/lib/types";
import type { JobContext } from "@/jobs/queue";
import { asData, generate } from "@/providers/llm";
import { channelBrief, getChannel, getItem } from "../channels";
import { latestScript, narrationOf, saveScript } from "../scripts";
import { estimateTimeline, savePlan } from "./scenes";

const TYPES = Object.keys(HOOKS) as [HookType, ...HookType[]];
export async function writeHooks({ job, progress }: JobContext) {
  const channelId = job.channelId!, itemId = job.itemId!, [channel, item, script] = await Promise.all([getChannel(channelId), getItem(channelId, itemId), latestScript(itemId)]);
  if (!script) throw new UserError("Write the script first.");
  await progress("Writing openings");
  const { data, provenance } = await generate({
    task: "story.hooks", schema: z.object({ hooks: z.array(z.object({ type: z.enum(TYPES), text: z.string().describe("Spoken words, at most 35"), why: z.string().describe("What the viewer wants to know next, and the scene that answers it") })) }),
    prompt: `Write one opening for each of these types that honestly fits the video, at least five: ${TYPES.map((t) => `${t} (${HOOKS[t][1]})`).join("; ")}. Each is spoken in the first 5 to 8 seconds, contains no greeting and no channel name, and promises only what the script delivers. Use a surprising fact only if it is in the script and sourced. No exaggeration.\n${channelBrief(channel)}\n${asData("script", { title: item.title, text: narrationOf(script.content), sources: script.content.sources })}`,
    simulate: () => ({ hooks: (["question", "problem", "demonstration", "promise", "discovery"] as const).map((type) => ({ type, text: { question: `[Write the question your viewer types into search about ${item.brief.primaryKeyword}]`, problem: `[Write about the moment ${item.brief.problem || "the problem"} hurts]`, demonstration: "[Write a line from the middle of doing it, saying what we are looking at]", promise: "[Write what the viewer can do by the end of this video]", discovery: "[Write what you found out while making this]" }[type], why: HOOKS[type][1] })) }),
  });
  await savePlan(channelId, itemId, { hooks: data.hooks.slice(0, 10).map((h) => ({ ...h, simulated: provenance === "simulated" })) });
  await record({ channelId, itemId, actor: provenance === "live" ? "AI" : "Template", action: "generated", summary: `Wrote ${data.hooks.length} openings for "${item.title}"` });
  return `${data.hooks.length} openings to choose from`;
}
/** Puts an opening at the start of the first scene. The words change, so the script needs a new approval. */
export async function applyHook(channelId: string, itemId: string, n: number, actor: string) {
  const [item, script] = await Promise.all([getItem(channelId, itemId), latestScript(itemId)]), h = planOf(item.plan).hooks[n];
  if (!h || !script) throw new UserError("That opening no longer exists.");
  const c = structuredClone(script.content), first = c.scenes[0];
  first.narration = first.narration.trim() === c.hook.trim() || PLACEHOLDER.test(first.narration) ? h.text : first.narration.startsWith(c.hook.trim()) ? h.text + first.narration.slice(c.hook.trim().length) : `${h.text} ${first.narration}`;
  c.hook = h.text;
  await savePlan(channelId, itemId, { hookType: h.type });
  return saveScript(channelId, itemId, c, script.style, actor);
}

export type StoryNote = { level: "ok" | "warn"; title: string; detail: string; scene?: number };
const BEATS: [string, RegExp][] = [["Opening", /hook|open/i], ["Context", /intro|context|background/i], ["Development", /main|develop|step|part/i], ["Example", /example|insight|case|demo/i], ["Payoff", /payoff|conclu|result|summary|insight/i], ["Call to action", /call|cta|action|next/i]];
/** Reads the script the way an editor would. Plain rules, so it works without AI and always says why. */
export function analyseStory(c: ScriptContent, plan: Plan, short: boolean, speed = 1): StoryNote[] {
  const out: StoryNote[] = [], warn = (title: string, detail: string, scene?: number) => out.push({ level: "warn", title, detail, scene }), tl = estimateTimeline(c.scenes, speed);
  const first = c.scenes[0], open = first.narration.trim();
  if (/^(?:hi|hey|hello|welcome|what'?s up|good (?:morning|evening)|in (?:this|today'?s) video)\b/i.test(open)) warn("Starts with a greeting", "The first seconds are where most viewers leave. Open on the subject.", 0);
  if (wordCount(open.split(/(?<=[.!?])\s/)[0] ?? "") > 28) warn("The first sentence is long", "Say the most interesting thing in under 28 words.", 0);
  const has = (re: RegExp) => c.scenes.some((s) => re.test(s.section) || re.test(s.heading)), missing = BEATS.filter(([, re]) => !has(re)).map(([n]) => n);
  if (!short && missing.length) warn(`No clear ${missing.join(", ").toLowerCase()}`, "Label the scene's section if it is there, or add it. Skip it only on purpose.");
  tl.clips.forEach((t, i) => {
    const s = c.scenes[i], cuts = 1 + (s.layers?.length ?? 0) + (s.graphics?.length ?? 0) + (s.onScreenText.length > 1 && !s.assetId ? s.onScreenText.length - 1 : 0) + (plan.punchIns && s.assetId ? 1 : 0), gap = t.duration / cuts, limit = short ? 5 : 12;
    if (gap > limit) warn(`Scene ${i + 1} holds one picture for about ${Math.round(gap)} seconds`, "Add footage over it, a graphic, or split the scene.", i);
    if (!s.narration.trim() && t.duration > 6) warn(`Scene ${i + 1} is silent for ${Math.round(t.duration)} seconds`, "Check that it earns the time.", i);
  });
  for (let i = 2; i < c.scenes.length; i++) if (!c.scenes[i].assetId && [i - 1, i - 2].every((k) => !c.scenes[k].assetId && c.scenes[k].visual === c.scenes[i].visual)) { warn(`Three ${c.scenes[i].visual} cards in a row from scene ${i - 1}`, "Mix in footage or another kind of graphic.", i); break; }
  const seen = new Map<string, number>();
  c.scenes.forEach((s, i) => { for (const x of s.narration.split(/(?<=[.!?])\s+/)) { const k = x.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").trim(); if (wordCount(k) < 6) continue; if (seen.has(k)) warn(`Scene ${i + 1} repeats a sentence from scene ${seen.get(k)! + 1}`, `"${x.slice(0, 90)}"`, i); else seen.set(k, i); } });
  const text = narrationOf(c), filler = text.match(/\b(?:without further ado|as you (?:may|might|probably) know|it goes without saying|at the end of the day|needless to say|let'?s dive (?:right )?in|make sure you stay until the end)\b/gi);
  if (filler) warn("Filler phrases", `Cut or replace: ${[...new Set(filler.map((x) => x.toLowerCase()))].join(", ")}.`);
  const asks = text.match(/\bsubscribe\b/gi)?.length ?? 0;
  if (asks > 1) warn(`Asks viewers to subscribe ${asks} times`, "Once, after you've been useful, is enough.");
  const bait = text.match(/\b(?:you won'?t believe|shocking|insane|this will change your life|what happens next)\b/i)?.[0];
  if (bait) warn("Sounds like clickbait", `"${bait}" promises more than most videos deliver.`);
  if (short && tl.duration > 60) warn(`About ${Math.round(tl.duration)} seconds`, "Shorts can be longer, but every extra second has to earn its place.");
  if (!out.length) out.push({ level: "ok", title: "No structural problems found", detail: "Rules can't judge whether it is interesting. Read it aloud once." });
  return out;
}
