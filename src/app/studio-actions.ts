"use server";
import { and, eq } from "drizzle-orm";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { db, schema } from "@/db";
import { enqueue } from "@/jobs/queue";
import { zBool, zId, zLines, zOptional } from "@/lib/action";
import { channelAction } from "@/lib/channel";
import { PRESETS, graphicSchema, layerSchema, planSchema, shotSchema } from "@/lib/cinema";
import { UserError } from "@/lib/errors";
import { ffmpeg } from "@/lib/proc";
import { getSettings, saveSettings, settingsSchema } from "@/lib/settings";
import { downloadTo } from "@/lib/storage";
import { TRANSITIONS, VISUALS } from "@/lib/types";
import { addStock, getAsset, storeBuffer } from "@/services/assets";
import { getItem } from "@/services/channels";
import { latestScript, saveScript } from "@/services/scripts";
import { clearUnknown } from "@/services/studio/budget";
import { saveReference } from "@/services/studio/direction";
import { checkClip, requestClip } from "@/services/studio/generate";
import { approveStoryboard, editScenes, patchScene, savePlan, sceneHash } from "@/services/studio/scenes";
import { createShort } from "@/services/studio/shorts";
import { applyHook } from "@/services/studio/story";

const zItem = z.object({ itemId: zId }), zScene = zItem.extend({ scene: z.coerce.number().int().min(0).max(79) }), zNum = (max: number) => zOptional(z.coerce.number().min(0).max(max));
type C = { user: { id: string }; channel: { id: string } };
const start = (type: string, message: string) => async (v: { itemId: string; scene?: number } & Record<string, unknown>, c: C) => {
  const { itemId, ...payload } = v;
  await getItem(c.channel.id, itemId);
  return { message, jobId: await enqueue({ type, channelId: c.channel.id, itemId, payload, dedupeKey: `${type}:${itemId}${v.scene ?? ""}`, requestedBy: c.user.id }) };
};

// ---------- story and storyboard ----------
export const hooksAction = channelAction("editor", zItem, start("story.hooks", "Writing"));
export const placeHookAction = channelAction("editor", zItem.extend({ n: z.coerce.number().int().min(0) }), async (v, { user, channel }) => `Opening placed. The words changed, so version ${await applyHook(channel.id, v.itemId, v.n, user.name)} needs a fact check and your approval`);
export const directAction = channelAction("editor", zItem.extend({ only: zOptional(z.coerce.number().int().min(0)) }), start("storyboard.direct", "Directing"));
export const saveShotAction = channelAction("editor", zScene.extend({ ...shotSchema.omit({ referenceIds: true, source: true }).shape, references: z.array(zId).default([]) }), async ({ itemId, scene, references, ...shot }, { channel }) => {
  await patchScene(channel.id, itemId, scene, (s) => { s.shot = shotSchema.parse({ ...shot, referenceIds: references, source: "manual" }); s.approved = null; });
  return "Direction saved";
});
export const saveWordsAction = channelAction("editor", zScene.extend({ narration: z.string().trim().max(6000), heading: z.string().trim().min(1).max(200), onScreenText: zLines, visual: z.enum(VISUALS) }), async (v, { user, channel }) => {
  const script = await latestScript(v.itemId), s = script?.content.scenes[v.scene];
  await getItem(channel.id, v.itemId);
  if (!script || !s) throw new UserError("That scene no longer exists.");
  Object.assign(s, { narration: v.narration, heading: v.heading, onScreenText: v.onScreenText.slice(0, 8).map((x) => x.slice(0, 200)), visual: v.visual, approved: null });
  const version = await saveScript(channel.id, v.itemId, script.content, script.style, user.name);
  return version === script.version ? "Saved" : `Saved as version ${version}. New words need a fact check and approval`;
});
export const moveSceneAction = channelAction("editor", zScene.extend({ by: z.coerce.number().int().min(-1).max(1) }), async (v, { user, channel }) => {
  const script = await latestScript(v.itemId), to = v.scene + v.by;
  await getItem(channel.id, v.itemId);
  if (!script?.content.scenes[v.scene] || !script.content.scenes[to]) throw new UserError("It can't move further.");
  const [s] = script.content.scenes.splice(v.scene, 1);
  script.content.scenes.splice(to, 0, s);
  return `Moved. The order changed, so version ${await saveScript(channel.id, v.itemId, script.content, script.style, user.name)} needs approval`;
});
export const approveSceneAction = channelAction("editor", zScene.extend({ on: zBool }), async (v, { channel }) => {
  await patchScene(channel.id, v.itemId, v.scene, (s) => { if (v.on && !s.shot) throw new UserError("Give this scene direction first."); s.approved = v.on ? sceneHash(s) : null; });
  return v.on ? "Scene approved" : "Approval removed";
});
export const approveStoryboardAction = channelAction("editor", zItem, async (v, { user, channel }) => {
  await approveStoryboard(channel.id, v.itemId, user);
  await editScenes(channel.id, v.itemId, (all) => { for (const s of all) s.approved = sceneHash(s); });
  return "Storyboard approved. Paid clips can now be made, within your limits.";
});
export const previewSceneAction = channelAction("editor", zScene, async (v, c) => {
  const item = await getItem(c.channel.id, v.itemId);
  return start("render", "Rendering the preview")({ itemId: v.itemId, aspect: item.format === "short" ? "9:16" : "16:9", quality: "draft", burnCaptions: true, introOutro: false, music: "none", scene: v.scene }, c);
});

// ---------- footage ----------
export const brollAction = channelAction("editor", zScene, start("broll.match", "Searching"));
export const placeMatchAction = channelAction("editor", zScene.extend({ n: z.coerce.number().int().min(0), as: z.enum(["base", "layer"]) }), async (v, { channel }) => {
  const item = await getItem(channel.id, v.itemId), m = (await latestScript(v.itemId))?.content.scenes[v.scene]?.matches?.[v.n];
  if (!m) throw new UserError("Search again. The suggestions changed.");
  const a = m.provider === "library" ? await getAsset(channel.id, m.id) : await addStock(channel.id, v.itemId, { provider: m.provider, q: m.q, kind: m.kind, portrait: item.format === "short", id: m.id });
  await patchScene(channel.id, v.itemId, v.scene, (s) => { if (v.as === "base") { s.assetId = a.id; s.trim = null; } else s.layers = [...(s.layers ?? []), { assetId: a.id, at: 1, duration: 3, mode: "full" as const }].slice(0, 12); });
  return v.as === "base" ? "Now the main picture of this scene" : "Laid over the scene. Adjust it on the timeline";
});
export const clipAction = channelAction("editor", zScene.extend({ generator: z.string().max(100), prompt: z.string().max(3000).default(""), seconds: zNum(20), useImage: zBool, realistic: zBool, newTake: zBool, agreedUsd: z.coerce.number().min(0) }), async ({ itemId, generator, ...v }, { user, channel }) => {
  const [provider, ...model] = generator.split(":");
  return { message: "Requested", jobId: await requestClip(channel.id, itemId, { ...v, provider, model: model.join(":") }, user) };
});
export const checkClipAction = channelAction("editor", z.object({ id: zId }), async (v, { channel }) => ({ message: "Checking", jobId: await checkClip(channel.id, v.id) }));
export const settleAction = channelAction("owner", z.object({ id: zId, charged: z.enum(["yes", "no"]) }), async (v, { channel }) => { await clearUnknown(channel.id, v.id, v.charged === "yes"); return "Settled"; });

// ---------- timeline, look and sound ----------
const zTimeline = z.array(z.object({ hold: z.number().min(0).max(120).nullable(), trim: z.number().min(0).max(3600).nullable(), focus: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).nullable(), transition: z.enum(TRANSITIONS), layers: z.array(layerSchema).max(12), graphics: z.array(graphicSchema).max(6) })).max(80);
export const saveTimelineAction = channelAction("editor", zItem.extend({ timeline: z.string().max(400_000) }), async (v, { channel }) => {
  let raw: unknown;
  try { raw = JSON.parse(v.timeline); } catch { throw new UserError("The timeline couldn't be read. Reload the page."); }
  const t = zTimeline.safeParse(raw);
  if (!t.success) { const i = t.error.issues[0]; throw new UserError(`Scene ${Number(i.path[0]) + 1}, ${i.path.slice(1).join(" ")}: ${i.message}`); }
  for (const id of new Set(t.data.flatMap((x) => x.layers.map((l) => l.assetId)))) if (!["image", "video"].includes((await getAsset(channel.id, id)).kind)) throw new UserError("Only pictures and video can lie over a scene.");
  await editScenes(channel.id, v.itemId, (all) => {
    if (all.length !== t.data.length) throw new UserError("The script changed while you were editing. Reload the page.");
    all.forEach((s, i) => { const before = sceneHash(s); Object.assign(s, t.data[i]); if (s.approved === before && sceneHash(s) !== before) s.approved = null; });
  });
  return "Timeline saved";
});
export const presetAction = channelAction("editor", zItem.extend({ preset: z.string().max(40) }), async (v, { channel }) => {
  const p = PRESETS[v.preset];
  if (!p) throw new UserError("Unknown style.");
  await savePlan(channel.id, v.itemId, { ...p.plan, preset: v.preset });
  return `${p.name} applied to colour, voice and music. Direct the scenes again to use its camera and light`;
});
export const savePlanAction = channelAction("editor", zItem.extend(planSchema.pick({ grade: true, gradeStrength: true, fps: true, resolution: true, codec: true, voiceStyle: true, music: true, musicLevel: true, ducking: true, sfxLevel: true }).shape).extend({ matchExposure: zBool, voiceEq: zBool, voiceCompress: zBool, denoise: zBool, animate: zBool, punchIns: zBool, grain: zBool }), async ({ itemId, ...plan }, { channel }) => { await savePlan(channel.id, itemId, plan); return "Saved. The next render uses it"; });
export const saveCapAction = channelAction("owner", zItem.extend({ capUsd: zNum(10_000) }), async (v, { channel }) => { await savePlan(channel.id, v.itemId, { capUsd: v.capUsd ?? null }); return "Saved"; });
export const sceneGradeAction = channelAction("editor", zScene.extend({ grade: zOptional(planSchema.shape.grade.unwrap()) }), async (v, { channel }) => { await patchScene(channel.id, v.itemId, v.scene, (s) => { s.grade = v.grade ?? null; }); return v.grade ? "This scene has its own look" : "Uses the video's look"; });

// ---------- quality, Shorts, references, limits ----------
export const qcAction = channelAction("editor", zItem.extend({ renderId: zId }), start("qc.run", "Checking"));
export const findShortsAction = channelAction("editor", zItem, start("shorts.find", "Looking"));
export const createShortAction = channelAction("editor", zItem.extend({ n: z.coerce.number().int().min(0) }), async (v, { user, channel }) => `Started "${(await createShort(channel.id, v.itemId, v.n, user.name)).title}". It has its own script, checks and approval`);
export const frameAction = channelAction("editor", zItem.extend({ renderId: zId, at: z.coerce.number().min(0).max(36_000) }), async (v, { channel }) => {
  const item = await getItem(channel.id, v.itemId), [r] = await db.select().from(schema.renders).where(and(eq(schema.renders.id, v.renderId), eq(schema.renders.itemId, v.itemId)));
  if (!r?.storageKey) throw new UserError("That video no longer exists.");
  if (r.durationSec && v.at >= r.durationSec) throw new UserError(`The video is ${Math.floor(r.durationSec)} seconds long.`);
  // The picture keeps the marks of what it shows, so a realistic AI frame still needs its disclosure.
  const used = r.usedAssetIds.length ? await Promise.all(r.usedAssetIds.map((id) => getAsset(channel.id, id))) : [], dir = await mkdtemp(path.join(os.tmpdir(), "yta-frame-"));
  try {
    const video = path.join(dir, "v.mp4"), png = path.join(dir, "f.png");
    await downloadTo(r.storageKey, video);
    await ffmpeg(["-ss", String(v.at), "-i", video, "-frames:v", "1", png]);
    await storeBuffer(await readFile(png), { channelId: channel.id, itemId: v.itemId, name: `Frame of ${item.title} at ${v.at}s`.slice(0, 120), source: "Your video", license: "I made it", attribution: [...new Set(used.map((a) => a.attribution).filter(Boolean))].join("; ").slice(0, 500), aiGenerated: used.some((a) => a.aiGenerated), realisticAi: used.some((a) => a.realisticAi), simulated: used.some((a) => a.simulated) });
  } finally { await rm(dir, { recursive: true, force: true }); }
  return "Saved to the media library. Use it as a thumbnail picture";
});
export const saveReferenceAction = channelAction("editor", z.object({ kind: z.enum(["character", "location", "object", "style"]), name: z.string().trim().min(1, "Give it a name").max(80), description: z.string().trim().min(10, "Describe what must stay the same").max(600), assetId: zOptional(zId) }), async (v, { channel }) => { if (v.assetId) await getAsset(channel.id, v.assetId); await saveReference(channel.id, { ...v, assetId: v.assetId ?? null }); return `Saved ${v.name}`; });
export const deleteReferenceAction = channelAction("editor", z.object({ id: zId }), async (v, { channel }) => { await db.delete(schema.references).where(and(eq(schema.references.id, v.id), eq(schema.references.channelId, channel.id))); return "Deleted"; });
export const saveBudgetAction = channelAction("owner", settingsSchema.shape.budget.unwrap(), async (budget) => { await saveSettings({ ...(await getSettings()), budget }); return "Limits saved"; });
