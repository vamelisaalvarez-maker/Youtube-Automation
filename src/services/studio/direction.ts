import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { ANGLES, COMPOSITIONS, LENSES, LIGHTS, MOVES, planOf, presetOf, shotSchema, type Plan, type Shot } from "@/lib/cinema";
import { record } from "@/lib/activity";
import { UserError } from "@/lib/errors";
import type { Scene } from "@/lib/types";
import type { JobContext } from "@/jobs/queue";
import { asData, generate } from "@/providers/llm";
import type { VideoProvider } from "@/providers/video";
import { channelBrief, getChannel, getItem } from "../channels";
import { latestScript } from "../scripts";
import { editScenes } from "./scenes";

export type Reference = typeof schema.references.$inferSelect;
export const listReferences = (channelId: string) => db.select().from(schema.references).where(eq(schema.references.channelId, channelId)).orderBy(desc(schema.references.createdAt));

/** First match wins. Whole words, so "map" doesn't match "mapping". */
const CUES: [RegExp, keyof typeof ANGLES][] = [
  [/\b(?:city|cities|landscape|coast|mountains?|island|neighbou?rhood|region|country|countries)\b/i, "aerial"], [/\b(?:screen|app|spreadsheet|phone|laptop|click|type|keyboard|cursor)\b/i, "over_shoulder"],
  [/\b(?:texture|grain|fibre|fiber|surface|ink|thread|crystal|leaf|insect)\b/i, "macro"], [/\b(?:product|bottle|package|device|tool|gadget)\b/i, "product"], [/\b(?:coins?|receipt|bill|label|price|button|ingredient|detail)\b/i, "close"],
  [/\b(?:hands?|write|writing|fold|cut|pour|build|repair|cook|draw)\b/i, "pov"], [/\b(?:room|office|kitchen|street|workshop|market|house|home)\b/i, "environment"],
];
/** Direction from plain rules: the opening establishes, wide and tight alternate, and a camera move never repeats back to back. */
export function suggestShots(scenes: Scene[], plan: Plan): Shot[] {
  const p = presetOf(plan), out: Shot[] = [];
  scenes.forEach((s, i) => {
    const text = `${s.heading} ${s.footage} ${s.visualPrompt} ${s.narration}`, prev = out[i - 1];
    let angle: Shot["angle"] = i === 0 ? "wide" : CUES.find(([re]) => re.test(text))?.[1] ?? (["medium", "close", "environment"] as const)[i % 3];
    if (prev?.angle === angle) angle = angle === "close" ? "medium" : "close";
    const last = i === scenes.length - 1, tight = ["close", "extreme_close", "macro", "product"].includes(angle);
    let movement: Shot["movement"] = last ? "pull_out" : p.moves[i % p.moves.length];
    if (prev?.movement === movement) movement = p.moves[(i + 1) % p.moves.length] === movement ? "static" : p.moves[(i + 1) % p.moves.length];
    if (angle === "aerial" && movement === "static") movement = "push_in";
    out.push(shotSchema.parse({
      description: (s.footage || s.visualPrompt || s.heading).slice(0, 1200), objective: `Let viewers see: ${s.heading}`.slice(0, 400), subject: s.heading.slice(0, 400), angle, movement, lighting: p.light, palette: p.palette, lens: angle === "macro" ? "macro" : tight ? "85mm" : angle === "wide" || angle === "aerial" ? "24mm" : p.lens,
      composition: i === 0 ? "negative" : s.graphics?.some((g) => g.kind === "lower_third") ? "negative" : (["thirds", "layered", "leading", "framed"] as const)[i % 4], negative: "text, captions, logos, watermarks, distorted hands or faces", source: "rules",
    }));
  });
  return out;
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim().replace(/[.;,]+$/, "");
/** The most important facts come first, so a cut at the provider's limit loses the least. */
export function buildPrompt(shot: Shot, p: Pick<VideoProvider, "id" | "maxPrompt">, refs: Pick<Reference, "id" | "name" | "description">[] = []) {
  const used = refs.filter((r) => shot.referenceIds.includes(r.id));
  const lines = [
    `${ANGLES[shot.angle][1]}: ${clean(shot.description || shot.subject)}`,
    shot.subject && clean(shot.subject) !== clean(shot.description) && `Subject: ${clean(shot.subject)}`,
    ...used.map((r) => `${r.name}, always exactly the same: ${clean(r.description)}`),
    shot.environment && `Setting: ${clean(shot.environment)}`, shot.subjectMotion && `Action: ${clean(shot.subjectMotion)}`, shot.backgroundMotion && `In the background: ${clean(shot.backgroundMotion)}`,
    `Camera: ${MOVES[shot.movement][1]}, ${LENSES[shot.lens][1]}`, `Light: ${LIGHTS[shot.lighting][1]}`, `Composition: ${COMPOSITIONS[shot.composition][1]}`,
    shot.palette && `Colours: ${clean(shot.palette)}`, shot.atmosphere && `Atmosphere: ${clean(shot.atmosphere)}`,
    "One continuous shot with natural, physically plausible motion", p.id === "veo" && "Sound: quiet room tone only, no speech, no music",
    // Runway's API has no field for exclusions, and its models tend to draw what a prompt names. So they stay out and are shown to the user instead.
    shot.negative && p.id !== "runway" && `Avoid: ${clean(shot.negative)}`,
  ].filter((x): x is string => !!x).map((x) => x[0].toUpperCase() + x.slice(1));
  let out = "";
  for (const l of lines) { const next = out ? `${out}. ${l}` : l; if (next.length + 1 > p.maxPrompt) { if (!out) out = l.slice(0, p.maxPrompt - 1); continue; } out = next; }
  return `${out}.`;
}

const aiShot = shotSchema.omit({ referenceIds: true, source: true }).extend({ references: z.array(z.string()).describe("Names from the reference list that appear in this scene") });
export async function directStoryboard({ job, progress }: JobContext) {
  const channelId = job.channelId!, itemId = job.itemId!, { only } = z.object({ only: z.coerce.number().int().min(0).nullish() }).parse(job.payload);
  const [channel, item, script, refs] = await Promise.all([getChannel(channelId), getItem(channelId, itemId), latestScript(itemId), listReferences(channelId)]);
  if (!script) throw new UserError("Write the script first.");
  const plan = planOf(item.plan), style = presetOf(plan), scenes = script.content.scenes, rules = suggestShots(scenes, plan);
  await progress("Planning the shots");
  const { data, provenance } = await generate({
    task: "storyboard.direct", schema: z.object({ shots: z.array(aiShot) }),
    prompt: `You are the director and cinematographer. Give each scene one shot, in order: exactly ${scenes.length} shots. Style: ${style.name}, ${style.what.toLowerCase()}. ${item.format === "short" ? "The frame is vertical 9:16." : "The frame is 16:9."}
Be concrete: name visible things, materials, actions and light, never just "cinematic" or "high quality". Vary shot size between neighbours and never repeat a camera move twice in a row. Each shot must show what the narration says at that moment. Keep recurring people, places and objects identical by naming the matching reference. Show no real, identifiable person, brand or trademark, and nothing staged to look like news footage of a real event. Leave room for on-screen text where a scene has any.
${channelBrief(channel)}\n${asData("references", refs.map((r) => ({ name: r.name, kind: r.kind, description: r.description })))}\n${asData("scenes", scenes.map((s, i) => ({ scene: i + 1, heading: s.heading, narration: s.narration, onScreenText: s.onScreenText, footage: s.footage })))}`,
    simulate: () => ({ shots: rules.map((r) => ({ ...r, references: [] })) }),
  });
  if (data.shots.length !== scenes.length) throw new Error(`Expected ${scenes.length} shots and got ${data.shots.length}`);
  await editScenes(channelId, itemId, (now) => {
    if (now.length !== scenes.length || now.some((s, i) => s.heading !== scenes[i].heading)) throw new UserError("The script changed while the shots were being planned. Start again.");
    now.forEach((s, i) => {
      if (only != null && i !== only) return;
      const { references, ...x } = data.shots[i];
      s.shot = shotSchema.parse({ ...x, referenceIds: refs.filter((r) => references.includes(r.name)).map((r) => r.id).slice(0, 6), source: provenance === "live" ? "ai" : "rules" });
      if (s.transition === "fade" && i > 0) s.transition = style.transition as Scene["transition"];
    });
  });
  await record({ channelId, itemId, actor: provenance === "live" ? "AI" : "Shot rules", action: "generated", summary: `Directed ${only != null ? `scene ${only + 1}` : `${scenes.length} scenes`} of "${item.title}"` });
  return only != null ? `Scene ${only + 1} has new direction` : `${scenes.length} scenes have direction`;
}
export async function saveReference(channelId: string, v: Omit<typeof schema.references.$inferInsert, "channelId" | "id">) { await db.insert(schema.references).values({ ...v, channelId }); }
