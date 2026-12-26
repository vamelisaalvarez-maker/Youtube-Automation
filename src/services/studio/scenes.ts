import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { planSchema, planOf, type Plan } from "@/lib/cinema";
import { sha256 } from "@/lib/crypto";
import { UserError } from "@/lib/errors";
import { wordCount } from "@/lib/text";
import type { Scene, ScriptContent } from "@/lib/types";
import { getItem } from "../channels";
import { LOCKED } from "../ideas";
import { LEAD, TAIL, buildTimeline } from "../render/timeline";
import { latestScript, sceneSchema, type Script } from "../scripts";

const words = (s: Scene) => [s.heading, s.narration, s.onScreenText];
const direction = (s: Scene) => { const shot = { ...s.shot, source: undefined }; return [s.visual, shot, s.transition, s.hold ?? null]; };
/** Covers what is said and how it is shot. Files are left out, because they are made after the approval. */
export const storyboardHash = (c: ScriptContent) => sha256(JSON.stringify(c.scenes.map((s) => [words(s), direction(s)])));
export const sceneHash = (s: Scene) => sha256(JSON.stringify([words(s), direction(s), s.assetId ?? null, s.layers ?? [], s.graphics ?? [], s.grade ?? null, s.focus ?? null, s.trim ?? null])).slice(0, 32);

export async function storyboardApproval(itemId: string, content: ScriptContent) {
  const a = schema.approvals;
  const [row] = await db.select().from(a).where(and(eq(a.itemId, itemId), eq(a.kind, "storyboard"))).orderBy(desc(a.createdAt)).limit(1);
  return row && row.subjectHash === storyboardHash(content) ? row : null;
}
export function storyboardProblems(script: Script | null) {
  if (!script) return ["Write the script first."];
  const out: string[] = [], bare = script.content.scenes.flatMap((s, i) => (s.shot ? [] : [i + 1]));
  if (bare.length) out.push(`Scene${bare.length > 1 ? "s" : ""} ${bare.join(", ")} still need${bare.length > 1 ? "" : "s"} direction.`);
  if (script.provenance === "simulated") out.push("The script is still an untouched template.");
  return out;
}
export async function approveStoryboard(channelId: string, itemId: string, user: { id: string; name: string }) {
  await getItem(channelId, itemId);
  const script = await latestScript(itemId), problems = storyboardProblems(script);
  if (problems.length) throw new UserError(problems.join(" "));
  await db.transaction(async (tx) => {
    await tx.insert(schema.approvals).values({ itemId, kind: "storyboard", subjectHash: storyboardHash(script!.content), userId: user.id });
    await tx.insert(schema.activity).values({ channelId, itemId, userId: user.id, actor: user.name, action: "approved", summary: "Approved the storyboard" });
  });
}
/** Changes production details of the current script under a row lock, so two finished jobs can't undo each other. Words are changed with saveScript. */
export async function editScenes(channelId: string, itemId: string, change: (scenes: Scene[], content: ScriptContent) => void) {
  const item = await getItem(channelId, itemId);
  if (LOCKED.includes(item.status)) throw new UserError("This video is already scheduled or published.");
  return db.transaction(async (tx) => {
    const s = schema.scripts, [row] = await tx.select().from(s).where(eq(s.itemId, itemId)).orderBy(desc(s.version)).limit(1).for("update");
    if (!row) throw new UserError("Write the script first.");
    const before = JSON.stringify(row.content.scenes.map(words));
    change(row.content.scenes, row.content);
    if (JSON.stringify(row.content.scenes.map(words)) !== before) throw new Error("editScenes can't change the words of a script");
    for (const x of row.content.scenes) sceneSchema.parse(x);
    await tx.update(s).set({ content: row.content }).where(eq(s.id, row.id));
    return row.content;
  });
}
export const patchScene = (channelId: string, itemId: string, n: number, change: (s: Scene) => void) => editScenes(channelId, itemId, (scenes) => {
  if (!scenes[n]) throw new UserError("That scene no longer exists.");
  change(scenes[n]);
});
export async function savePlan(channelId: string, itemId: string, patch: Partial<Plan>) {
  const item = await getItem(channelId, itemId);
  if (LOCKED.includes(item.status)) throw new UserError("This video is already scheduled or published.");
  const plan = planSchema.parse({ ...planOf(item.plan), ...patch });
  await db.update(schema.items).set({ plan }).where(eq(schema.items.id, itemId));
  return plan;
}

/** Length of a scene before anything is recorded: 150 words a minute, corrected by the voice's speed. */
export const estimateScene = (s: Pick<Scene, "narration" | "hold">, speed: number, measured?: number | null) => {
  const spoken = measured ?? (wordCount(s.narration) / 150) * 60 / speed;
  return Math.max(s.narration.trim() ? LEAD + spoken + TAIL : 3, s.hold ?? 0);
};
export function estimateTimeline(scenes: Scene[], speed: number, voices = new Map<string, number | null>()) {
  return buildTimeline(scenes.map((s) => ({ transition: s.transition, duration: estimateScene(s, speed, s.voiceAssetId ? voices.get(s.voiceAssetId) : null) })));
}
