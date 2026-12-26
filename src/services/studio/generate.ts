import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { db, schema } from "@/db";
import { enqueue, type JobContext } from "@/jobs/queue";
import { planOf } from "@/lib/cinema";
import { PermanentError, UserError, errorText } from "@/lib/errors";
import { record } from "@/lib/activity";
import { HttpError } from "@/lib/http";
import { getSettings } from "@/lib/settings";
import { clipSeconds, downloadClip, keyFor, videoProvider } from "@/providers/video";
import { assetBuffer, getAsset, storeBuffer } from "../assets";
import { getChannel, getItem } from "../channels";
import { LOCKED } from "../ideas";
import { latestScript } from "../scripts";
import { mark, newTake, reserve, settleFailure, usd, type Generation } from "./budget";
import { buildPrompt, listReferences } from "./direction";
import { drawClip } from "./local-clip";
import { estimateScene, patchScene, storyboardApproval } from "./scenes";

type Prices = Awaited<ReturnType<typeof getSettings>>["prices"];
export const priceOf = (prices: Prices, provider: string, model: string, seconds: number) => (prices[`${provider}:${model}` as keyof Prices] ?? 0) * seconds;
export type ClipRequest = { scene: number; provider: string; model: string; prompt?: string; seconds?: number; useImage: boolean; realistic: boolean; newTake: boolean; /** The price the person saw and agreed to. */ agreedUsd: number };

/** Books and queues one clip. The person has seen the price; if it changed since, nothing starts. */
export async function requestClip(channelId: string, itemId: string, r: ClipRequest, user: { id: string; role: string }) {
  const [channel, item, script, { prices }] = await Promise.all([getChannel(channelId), getItem(channelId, itemId), latestScript(itemId), getSettings()]);
  if (LOCKED.includes(item.status)) throw new UserError("This video is already scheduled or published.");
  const s = script?.content.scenes[r.scene];
  if (!script || !s) throw new UserError("That scene no longer exists.");
  if (!s.shot) throw new UserError("Give this scene direction first.");
  const p = videoProvider(r.provider), m = p.models.find((x) => x.id === r.model);
  if (!m) throw new UserError("Choose a model this generator offers.");
  await keyFor(p);
  const picture = r.useImage && s.assetId ? await getAsset(channelId, s.assetId) : null, image = picture?.kind === "image" ? picture : null;
  if (r.useImage && !image) throw new UserError("This scene has no still picture to start from.");
  if (!m.text && !image) throw new UserError(`${m.name} needs a starting picture. Give the scene an image first.`);
  if (image && !m.image) throw new UserError(`${m.name} can't start from a picture.`);
  const want = r.seconds || estimateScene(s, channel.brand.voiceSpeed), seconds = clipSeconds(m, want), price = priceOf(prices, p.id, m.id, seconds);
  if (price > r.agreedUsd + 0.0005) throw new UserError(`This now costs about ${usd(price)}. Check it and try again.`);
  const prompt = (r.prompt?.trim() || buildPrompt(s.shot, p, await listReferences(channelId))).slice(0, p.maxPrompt), portrait = item.format === "short";
  const request = { prompt, seconds, portrait, imageId: image?.id ?? null, realistic: !p.local && r.realistic, words: s.narration };
  const { row, repeated } = await reserve({ kind: "video", channelId, itemId, scene: r.scene, provider: p.id, model: m.id, usd: price, simulated: p.simulated, storyboardApproved: !!(await storyboardApproval(itemId, script.content)), role: user.role, capUsd: planOf(item.plan).capUsd, request, key: [itemId, r.scene, prompt, seconds, portrait, image?.id ?? null, r.newTake ? newTake() : ""] });
  if (repeated && row.status === "succeeded") throw new UserError("You already have this exact clip in the media library. Tick \"Make another take\" to pay for a new one.");
  if (repeated && row.status === "unknown") throw new UserError("This same request got no clear answer earlier. Settle it under Costs first.");
  return enqueue({ type: "clip.generate", channelId, itemId, payload: { generationId: row.id }, dedupeKey: `clip:${row.id}`, requestedBy: user.id });
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const POLL = { everyMs: 10_000, forMs: 15 * 60_000 };

export async function generateClip({ job, progress }: JobContext) {
  const g = schema.generations, channelId = job.channelId!, [row] = await db.select().from(g).where(and(eq(g.id, String(job.payload.generationId)), eq(g.channelId, channelId)));
  if (!row) throw new PermanentError("That request no longer exists.");
  if (row.status === "succeeded") return "This clip is ready";
  if (row.status === "failed") throw new PermanentError(row.error ?? "This request failed.");
  const req = row.request as { prompt: string; seconds: number; portrait: boolean; imageId: string | null; realistic: boolean; words: string }, p = videoProvider(row.provider);
  if (p.local) {
    await progress("Drawing the clip");
    const { brand } = await getChannel(channelId), data = await drawClip({ seconds: req.seconds, portrait: req.portrait, brand, seed: parseInt(row.id.slice(0, 6), 16), label: p.simulated ? req.prompt : undefined }).catch(async (e) => { await mark(row.id, { status: "failed", error: errorText(e) }); throw e; });
    return keep(row, req, data, 0);
  }
  const key = await keyFor(p);
  let jobId = row.providerJobId;
  if (!jobId && row.status !== "queued") {
    // The worker stopped between sending and hearing back. Ask, where the provider can be asked. Never send it again.
    jobId = p.recover ? await p.recover(key, row.id) : null;
    if (!jobId) { await mark(row.id, { status: "unknown", error: "The worker stopped before an answer came back" }); throw new PermanentError(`${p.name} may or may not have accepted this request. Check your ${p.name} dashboard, then settle it under Costs.`); }
    await mark(row.id, { providerJobId: jobId, status: "running" });
  }
  if (!jobId) {
    await progress(`Sending to ${p.name}`);
    const image = req.imageId ? { mime: "image/jpeg", base64: (await sharp(await assetBuffer(channelId, req.imageId), { limitInputPixels: 80_000_000 }).rotate().resize(req.portrait ? 1080 : 1920, req.portrait ? 1920 : 1080, { fit: "cover", position: "attention" }).jpeg({ quality: 90 }).toBuffer()).toString("base64") } : null;
    const [mine] = await db.update(g).set({ status: "submitting" }).where(and(eq(g.id, row.id), eq(g.status, "queued"))).returning();
    if (!mine) throw new PermanentError("This request is already being sent.");
    try { jobId = await p.submit!(key, { model: row.model, prompt: req.prompt, seconds: req.seconds, portrait: req.portrait, image, key: row.id }); } catch (e) { return settleFailure(row.id, e); }
    await mark(row.id, { status: "running", providerJobId: jobId });
  }
  for (const end = Date.now() + POLL.forMs; Date.now() < end; await wait(POLL.everyMs)) {
    let s;
    // Asking for the state costs nothing, so a hiccup is simply asked again.
    try { s = await p.poll!(key, jobId); } catch (e) { if (e instanceof HttpError && [401, 403, 404].includes(e.status)) throw e; await progress(`${p.name} isn't answering, trying again`); continue; }
    if (s.state === "running") { await progress(`${p.name} is making the clip${s.note ? `, ${s.note}` : ""}`); continue; }
    if (s.state === "failed") { await mark(row.id, { status: "failed", error: s.error, actualUsd: s.usd ?? (s.charged ? row.estimateUsd : 0) }); throw new PermanentError(`${p.name}: ${s.error}`); }
    await progress("Downloading and checking the clip");
    return keep(row, req, await downloadClip(p, key, s.url), s.usd ?? row.estimateUsd);
  }
  throw new PermanentError(`${p.name} is still working on it. Use "Check again" under Costs. That costs nothing.`);
}
async function keep(row: Generation, req: { prompt: string; seconds: number; realistic: boolean; words: string }, data: Buffer, actualUsd: number) {
  const p = videoProvider(row.provider), channelId = row.channelId, itemId = row.itemId!, scene = row.scene!;
  await mark(row.id, { actualUsd });
  const a = await storeBuffer(data, { channelId, itemId, name: `Scene ${scene + 1}: ${req.prompt}`.slice(0, 120), source: p.name, license: p.simulated ? "Practice only" : p.local ? "Made on this machine" : "Generated for this channel", aiGenerated: !p.local, realisticAi: req.realistic, simulated: !!p.simulated });
  if (a.kind !== "video") throw new PermanentError(`${p.name} returned something that isn't a video.`);
  await mark(row.id, { status: "succeeded", assetId: a.id, error: null });
  let used = false;
  await patchScene(channelId, itemId, scene, (s) => { if (s.narration === req.words) { s.assetId = a.id; s.trim = null; s.approved = null; used = true; } }).catch(() => { /* The clip is kept in the library either way. */ });
  await record({ channelId, itemId, actor: p.name, action: "generated", summary: `Made a ${p.simulated ? "simulated " : ""}clip for scene ${scene + 1}${actualUsd ? `, about ${usd(actualUsd)}` : ""}` });
  return used ? `The clip is in scene ${scene + 1}` : "The clip is in the media library. The scene changed while it was made, so it wasn't placed";
}
/** Asks the provider about a clip again. Never sends a new request. */
export async function checkClip(channelId: string, id: string) {
  const g = schema.generations, [row] = await db.select().from(g).where(and(eq(g.id, id), eq(g.channelId, channelId)));
  if (!row?.providerJobId || !["running", "unknown"].includes(row.status)) throw new UserError("There is nothing to check for this request.");
  return enqueue({ type: "clip.generate", channelId, itemId: row.itemId, payload: { generationId: row.id }, dedupeKey: `clip:${row.id}` });
}
