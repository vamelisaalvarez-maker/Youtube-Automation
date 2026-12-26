import { desc, eq, max } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { GRADES, graphicSchema, layerSchema, shotSchema, type BrollMatch, type Grade } from "@/lib/cinema";
import { record } from "@/lib/activity";
import { sha256 } from "@/lib/crypto";
import { UserError } from "@/lib/errors";
import { PLACEHOLDER, wordCount } from "@/lib/text";
import { TRANSITIONS, VISUALS, type FactCheck, type Scene, type ScriptContent } from "@/lib/types";
import type { JobContext } from "@/jobs/queue";
import { asData, generate, research } from "@/providers/llm";
import { channelBrief, getChannel, getItem } from "./channels";
import { LOCKED } from "./ideas";

const s = schema.scripts;
export type Script = typeof s.$inferSelect;
export const STYLES = ["Channel tone", "Conversational teacher", "Calm documentary", "Energetic and quick", "Story first", "Straight to the point"] as const;
export const WORDS_PER_MINUTE = 150;

export const sceneSchema = z.object({
  heading: z.string().max(200), section: z.string().max(80), narration: z.string().max(6000), onScreenText: z.array(z.string().max(200)).max(8), visual: z.enum(VISUALS),
  footage: z.string().max(1000), visualPrompt: z.string().max(2000), sfx: z.string().max(200), editing: z.string().max(1000), transition: z.enum(TRANSITIONS),
  assetId: z.uuid().nullish(), voiceAssetId: z.uuid().nullish(), sfxAssetId: z.uuid().nullish(),
  shot: shotSchema.nullish(), hold: z.number().min(0).max(120).nullish(), focus: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).nullish(), trim: z.number().min(0).max(3600).nullish(),
  grade: z.enum(Object.keys(GRADES) as [Grade, ...Grade[]]).nullish(), layers: z.array(layerSchema).max(12).optional(), graphics: z.array(graphicSchema).max(6).optional(), matches: z.array(z.custom<BrollMatch>((v) => !!v && typeof v === "object")).max(12).optional(), approved: z.string().max(80).nullish(),
});
export const contentSchema = z.object({
  hook: z.string().max(1000), scenes: z.array(sceneSchema).min(1).max(80), music: z.string().max(300), engagementPrompt: z.string().max(500), cta: z.string().max(500),
  originalInsight: z.string().max(3000), sources: z.array(z.object({ title: z.string(), url: z.url({ protocol: /^https?$/ }) })).max(40), needsFactCheck: z.boolean(),
});
const genScene = z.object({
  heading: z.string().describe("Chapter-style heading, 2 to 6 words"), section: z.enum(["Hook", "Introduction", "Main", "Example", "Insight", "Engagement", "Conclusion", "Call to action"]),
  narration: z.string().describe("Exactly what the narrator says, as natural speech, with a transition into the next scene"), onScreenText: z.array(z.string()).describe("Up to five short lines"), visual: z.enum(VISUALS).describe("'footage' only when real or generated footage is essential"),
  footage: z.string().describe("Suggested footage or screen recording"), visualPrompt: z.string().describe("Prompt for an original illustration without real people, brands or text"),
  sfx: z.string().describe("Sound effect such as 'whoosh' or 'pop', or empty"), editing: z.string(), transition: z.enum(TRANSITIONS),
});
const genSchema = z.object({
  hook: z.string(), scenes: z.array(genScene), music: z.string().describe("Mood and tempo of background music"), engagementPrompt: z.string(), cta: z.string(),
  originalInsight: z.string().describe("The one thing this video adds that others don't. If it needs the creator's own experience, write [Add ...] describing what to add"),
});

export async function latestScript(itemId: string): Promise<Script | null> {
  return (await db.select().from(s).where(eq(s.itemId, itemId)).orderBy(desc(s.version)).limit(1))[0] ?? null;
}
export const scriptHash = (c: ScriptContent) => sha256(JSON.stringify(c.scenes.map((x) => [x.heading, x.narration, x.onScreenText])));
export const narrationOf = (c: ScriptContent) => c.scenes.map((x) => x.narration).join("\n");
export const estimateSeconds = (text: string, speed = 1) => (wordCount(text) / WORDS_PER_MINUTE / speed) * 60;

async function addVersion(itemId: string, v: Pick<Script, "style" | "content" | "provenance">) {
  return db.transaction(async (tx) => {
    const [{ n }] = await tx.select({ n: max(s.version) }).from(s).where(eq(s.itemId, itemId));
    const [row] = await tx.insert(s).values({ itemId, version: (n ?? 0) + 1, ...v }).returning();
    await tx.update(schema.items).set({ status: "script_draft" }).where(eq(schema.items.id, itemId));
    return row;
  });
}
const assertOpen = (status: (typeof schema.items.$inferSelect)["status"]) => {
  if (LOCKED.includes(status)) throw new UserError("This video is already scheduled or published, so its script is locked.");
};

export async function generateScript({ job, progress }: JobContext) {
  const channelId = job.channelId!, itemId = job.itemId!;
  const { style, instructions } = z.object({ style: z.string(), instructions: z.string().default("") }).parse(job.payload);
  const [channel, item] = await Promise.all([getChannel(channelId), getItem(channelId, itemId)]);
  assertOpen(item.status);
  await progress("Researching the topic");
  const facts = await research("script.research", `Collect accurate, current facts for a video titled "${item.title}" (keyword: ${item.brief.primaryKeyword}). Cover: ${item.brief.talkingPoints.join("; ")}`);
  await progress("Writing the script");
  const short = item.format === "short";
  const target = Math.round(item.brief.durationMinutes * WORDS_PER_MINUTE);
  const { data, provenance } = await generate({
    task: "script", schema: genSchema,
    prompt: `Write a complete ${short ? "vertical YouTube Short" : "long-form YouTube video"} script with a scene-by-scene storyboard. Aim for about ${target} spoken words in ${short ? "3 to 6" : `${Math.max(6, Math.round(item.brief.durationMinutes * 1.5))} or so`} scenes.
${short ? "Open with an immediate hook, cover one subject, keep it concise, end with a clear takeaway and a natural call to action." : "Structure: strong opening and hook, introduction, main sections, supporting examples, one original insight, smooth transitions, one natural engagement prompt, conclusion, call to action."}
Writing style: ${style === STYLES[0] ? channel.tone : style}. Write for the ear, in the channel's language. State a fact only if it's in the research notes or common knowledge; mark anything else [Add ...] for the creator.
${channelBrief(channel)}\n${asData("brief", { title: item.title, ...item.brief })}\n${asData("research notes", facts?.notes ?? "none")}\n${asData("creator instructions", instructions)}`,
    simulate: () => templateScript(item.title, item.brief, short),
  });
  const content: ScriptContent = {
    ...data, scenes: data.scenes.map((x) => ({ ...x, onScreenText: x.onScreenText.slice(0, 8) })), sources: facts?.sources ?? [], needsFactCheck: true,
  };
  const row = await addVersion(itemId, { style, content, provenance: provenance === "live" ? "estimate" : "simulated" });
  await record({ channelId, itemId, actor: provenance === "live" ? "AI" : "Template", action: "generated", summary: `Wrote script version ${row.version} for "${item.title}"` });
  return `Script version ${row.version} is ready to review`;
}
function templateScript(title: string, b: (typeof schema.items.$inferSelect)["brief"], short: boolean): z.infer<typeof genSchema> {
  const scene = (section: Scene["section"], heading: string, narration: string, visual: Scene["visual"], text: string[]): z.infer<typeof genScene> => ({
    section: section as z.infer<typeof genScene>["section"], heading, narration, visual, onScreenText: text, footage: `Footage that shows: ${heading.toLowerCase()}`,
    visualPrompt: `Simple flat illustration about ${b.primaryKeyword}, no text`, sfx: visual === "title" ? "whoosh" : "", editing: "Hold for the full narration", transition: "fade",
  });
  const points = b.talkingPoints.length ? b.talkingPoints : ["The first point"];
  return {
    hook: b.hook, music: "Calm and steady", engagementPrompt: "Which part is hardest for you?", cta: b.cta || "Subscribe for the next video", originalInsight: "[Add the one thing you know from your own experience]",
    scenes: [
      scene("Hook", title, `[Write a hook of one or two sentences about ${title}]`, "title", [title]),
      ...points.slice(0, short ? 2 : 6).map((p) => scene("Main", p, `[Write two to four sentences explaining: ${p}]`, "bullets", [p])),
      ...(short ? [] : [scene("Insight", "What I learned", "[Add your own example or result here]", "quote", ["Your insight"])]),
      scene("Call to action", "Next step", `[Write the takeaway in one sentence.] ${b.cta || "Subscribe for the next video."}`, "title", [b.cta || "Subscribe"]),
    ],
  };
}

/** Saving never overwrites an approved version: it adds a new one, and the approval no longer applies. */
export async function saveScript(channelId: string, itemId: string, content: ScriptContent, style: string, actor: string) {
  const item = await getItem(channelId, itemId);
  assertOpen(item.status);
  const prev = await latestScript(itemId);
  const spoken = !prev || scriptHash(prev.content) !== scriptHash(content);
  if (prev && !spoken) {
    // Only production details changed (footage, transitions, attached files): the approved words are untouched.
    await db.update(s).set({ content, style }).where(eq(s.id, prev.id));
    return prev.version;
  }
  const row = await addVersion(itemId, { content: { ...content, needsFactCheck: true }, style, provenance: "manual" });
  await record({ channelId, itemId, actor, action: "changed", summary: `Saved script version ${row.version} for "${item.title}"` });
  return row.version;
}

const checkSchema = z.object({
  claims: z.array(z.object({
    claim: z.string(), verdict: z.enum(["supported", "unsupported", "needs_source", "opinion"]), note: z.string(), sourceUrl: z.string().describe("URL from the research, or empty"),
  })),
});
/** Without an AI provider this only finds sentences that look like factual claims. It can't judge them. */
export function scanClaims(text: string) {
  const sentences = text.replace(/\s+/g, " ").split(/(?<=[.!?]["')\]]?)\s+/);
  return sentences.map((x) => x.trim()).filter((x) => !PLACEHOLDER.test(x) && /\d|percent|according to|studies|research shows|experts|proven|guarantee|\b(?:best|fastest|cheapest|largest|only|first)\b/i.test(x)).slice(0, 40);
}
export async function factCheck({ job, progress }: JobContext) {
  const channelId = job.channelId!, itemId = job.itemId!;
  const item = await getItem(channelId, itemId);
  const script = await latestScript(itemId);
  if (!script) throw new UserError("Write a script first.");
  const text = narrationOf(script.content) + "\n" + script.content.scenes.flatMap((x) => x.onScreenText).join("\n");
  await progress("Checking claims against the web");
  const web = await research("factcheck.research", `Verify the factual claims in this script. For each, say what reliable sources state.\n${asData("script", text)}`);
  const { data, provenance } = await generate({
    task: "factcheck", schema: checkSchema,
    prompt: `List every factual claim in the script and judge it. "supported" needs a source URL from the research or be undisputed common knowledge. Use "unsupported" when evidence contradicts it, "needs_source" when you can't confirm it, and "opinion" for views.\n${asData("script", text)}\n${asData("research", web ?? "none available")}`,
    simulate: () => ({ claims: scanClaims(text).map((claim) => ({ claim, verdict: "needs_source" as const, note: "Found by a text scan. Check it yourself and confirm.", sourceUrl: "" })) }),
  });
  const known = new Set(web?.sources.map((x) => x.url));
  const claims: FactCheck["claims"] = data.claims.map((c) => {
    const sourceUrl = known.has(c.sourceUrl) ? c.sourceUrl : "";
    return { ...c, sourceUrl, resolved: c.verdict === "supported" || c.verdict === "opinion" };
  });
  const sources = [...new Map([...script.content.sources, ...(web?.sources ?? [])].map((x) => [x.url, x])).values()].slice(0, 40);
  await db.update(s).set({
    factCheck: { checkedAt: new Date().toISOString(), provenance: provenance === "live" ? "live" : "estimate", claims }, content: { ...script.content, sources, needsFactCheck: false },
  }).where(eq(s.id, script.id));
  const open = claims.filter((c) => !c.resolved).length;
  await record({ channelId, itemId, actor: provenance === "live" ? "AI" : "Text scan", action: "generated", summary: `Checked ${claims.length} claims in "${item.title}", ${open} need attention` });
  return open ? `${open} claim${open === 1 ? " needs" : "s need"} your attention` : "No open claims";
}
export async function resolveClaim(channelId: string, itemId: string, index: number, sourceUrl: string, actor: string) {
  await getItem(channelId, itemId);
  const script = await latestScript(itemId);
  const claim = script?.factCheck?.claims[index];
  if (!script || !claim) throw new UserError("That claim is no longer in the current script.");
  if (claim.verdict === "unsupported" && !sourceUrl) throw new UserError("Sources contradict this claim. Edit the script, or give a source that supports it.");
  claim.resolved = true;
  if (sourceUrl) {
    claim.sourceUrl = sourceUrl;
    if (!script.content.sources.some((x) => x.url === sourceUrl)) script.content.sources.push({ title: new URL(sourceUrl).hostname, url: sourceUrl });
  }
  await db.update(s).set({ factCheck: script.factCheck, content: script.content }).where(eq(s.id, script.id));
  await record({ channelId, itemId, actor, action: "approved", summary: `Confirmed a claim: "${claim.claim.slice(0, 120)}"` });
}
/** Everything that stops a script from being approved, in words the creator can act on. */
export function scriptProblems(script: Script | null) {
  if (!script) return ["There is no script yet."];
  const out: string[] = [];
  const text = [narrationOf(script.content), ...script.content.scenes.flatMap((x) => [x.heading, ...x.onScreenText])].join("\n");
  if (PLACEHOLDER.test(text)) out.push(`Replace the placeholder text, such as "${text.match(PLACEHOLDER)![0].slice(0, 80)}".`);
  if (script.provenance === "simulated") out.push("This is an untouched template. Write your own version and save it.");
  if (script.content.needsFactCheck || !script.factCheck) out.push("Run the fact check on this version.");
  else {
    const open = script.factCheck.claims.filter((c) => !c.resolved).length;
    if (open) out.push(`Resolve ${open} open claim${open === 1 ? "" : "s"} in the fact check.`);
  }
  return out;
}
export async function approveScript(channelId: string, itemId: string, user: { id: string; name: string }) {
  const item = await getItem(channelId, itemId);
  assertOpen(item.status);
  const script = await latestScript(itemId);
  const problems = scriptProblems(script);
  if (problems.length) throw new UserError(problems.join(" "));
  await db.transaction(async (tx) => {
    await tx.insert(schema.approvals).values({ itemId, kind: "script", subjectHash: scriptHash(script!.content), userId: user.id });
    await tx.update(schema.items).set({ status: "script_approved" }).where(eq(schema.items.id, itemId));
    await tx.insert(schema.activity).values({ channelId, itemId, userId: user.id, actor: user.name, action: "approved", summary: `Approved script version ${script!.version} for "${item.title}"` });
  });
}
export async function isScriptApproved(itemId: string, script: Script | null) {
  if (!script) return false;
  const rows = await db.select().from(schema.approvals).where(eq(schema.approvals.itemId, itemId));
  return rows.some((a) => a.kind === "script" && a.subjectHash === scriptHash(script.content));
}
