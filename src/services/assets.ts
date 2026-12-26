import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { and, desc, eq } from "drizzle-orm";
import sharp from "sharp";
import { db, schema } from "@/db";
import { record } from "@/lib/activity";
import { planOf } from "@/lib/cinema";
import { getCredential } from "@/lib/credentials";
import { NotConfiguredError, UserError } from "@/lib/errors";
import { getSettings } from "@/lib/settings";
import { probe } from "@/lib/proc";
import { readBuffer, storage } from "@/lib/storage";
import { fetchStock, generateImage, type StockHit } from "@/providers/media";
import { getItem } from "./channels";
import { newTake, paidCall } from "./studio/budget";
import { patchScene } from "./studio/scenes";

export type Asset = typeof schema.assets.$inferSelect;
export const LICENSES = {
  own: "I made it", permission: "I have written permission", licensed: "I bought or hold a licence", public: "Public domain or CC0",
} as const;
export const MAX_UPLOAD = 500 * 1024 * 1024;

/** Decides the type from the file's contents. The browser's file name and MIME type are ignored. */
export async function inspect(file: string): Promise<{ kind: "image" | "video" | "audio"; mime: string; ext: string; duration: number | null; width?: number; height?: number }> {
  try {
    const m = await sharp(file, { limitInputPixels: 80_000_000 }).metadata();
    if (m.format && ["jpeg", "png", "webp"].includes(m.format)) { const turned = (m.orientation ?? 1) >= 5; return { kind: "image", mime: `image/${m.format}`, ext: m.format, duration: null, width: turned ? m.height : m.width, height: turned ? m.width : m.height }; }
  } catch { /* not an image */ }
  const p = await probe(file).catch(() => null);
  if (p?.video && p.duration > 0 && /mov|mp4|matroska|webm/.test(p.format)) return { kind: "video", ...(/matroska|webm/.test(p.format) ? { mime: "video/webm", ext: "webm" } : { mime: "video/mp4", ext: "mp4" }), duration: p.duration, width: p.video.width, height: p.video.height };
  if (p?.audio && p.duration > 0) {
    const known = ({ mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", flac: "audio/flac" } as Record<string, string>)[p.format];
    if (known) return { kind: "audio", mime: known, ext: p.format, duration: p.duration };
    if (/m4a|mp4/.test(p.format)) return { kind: "audio", mime: "audio/mp4", ext: "m4a", duration: p.duration };
  }
  throw new UserError("Use a JPEG, PNG or WebP image, an MP4, MOV or WebM video, or an MP3, WAV, OGG, FLAC or M4A audio file.");
}
type Details = Pick<Asset, "channelId" | "name" | "source" | "license"> & Partial<Pick<Asset, "itemId" | "attribution" | "sourceUrl" | "aiGenerated" | "realisticAi" | "simulated">> & { audioKind?: "voice" | "music" | "sfx" };
export async function storeFile(file: string, { audioKind = "voice", ...d }: Details) {
  const t = await inspect(file);
  const key = `assets/${d.channelId}/${randomUUID()}.${t.ext}`;
  await storage().put(key, createReadStream(file), t.mime);
  const [a] = await db.insert(schema.assets).values({ ...d, kind: t.kind === "audio" ? audioKind : t.kind, storageKey: key, mime: t.mime, bytes: (await stat(file)).size, durationSec: t.duration, width: t.width ?? null, height: t.height ?? null }).returning();
  return a;
}
export async function storeBuffer(data: Buffer, d: Details) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "yta-asset-"));
  try { const f = path.join(dir, "file"); await writeFile(f, data); return await storeFile(f, d); } finally { await rm(dir, { recursive: true, force: true }); }
}
export async function addStock(channelId: string, itemId: string | null, s: { provider: StockHit["provider"]; q: string; kind: "image" | "video"; portrait: boolean; id: string }) {
  const { hit, data } = await fetchStock(s.provider, s.q, s.kind, s.portrait, s.id);
  return storeBuffer(data, { channelId, itemId, name: hit.title.slice(0, 120), source: hit.provider, license: hit.license, attribution: hit.attribution, sourceUrl: hit.sourceUrl });
}
/** Paid. The same prompt is never paid for twice unless another take is asked for. */
export async function addGeneratedImage(channelId: string, itemId: string, r: { prompt: string; portrait: boolean; realistic: boolean; scene?: number; take?: boolean }, role: string) {
  if (!(await getCredential("OPENAI_API_KEY"))) throw new NotConfiguredError("Add an OpenAI API key under Settings to generate images.");
  const [{ imageModel, prices }, item] = await Promise.all([getSettings(), getItem(channelId, itemId)]);
  const row = await paidCall({ kind: "image", channelId, itemId, scene: r.scene ?? null, provider: "openai", model: imageModel, usd: prices.image, storyboardApproved: true, role, capUsd: planOf(item.plan).capUsd, request: { prompt: r.prompt, portrait: r.portrait }, key: [itemId, r.prompt, r.portrait, r.take ? newTake() : ""] },
    () => generateImage(r.prompt, r.portrait),
    async (_g, data) => ({ assetId: (await storeBuffer(data, { channelId, itemId, name: r.prompt.slice(0, 120), source: "OpenAI Images", license: "Generated for this channel", aiGenerated: true, realisticAi: r.realistic })).id }));
  if (!row.assetId) throw new UserError("You made this picture before and deleted it. Tick \"Make another take\" to pay for a new one.");
  return getAsset(channelId, row.assetId);
}

export const listAssets = (channelId: string) => db.select().from(schema.assets).where(eq(schema.assets.channelId, channelId)).orderBy(desc(schema.assets.createdAt)).limit(300);
export async function getAsset(channelId: string, id: string) {
  const [a] = await db.select().from(schema.assets).where(and(eq(schema.assets.id, id), eq(schema.assets.channelId, channelId)));
  if (!a) throw new UserError("That file no longer exists.");
  return a;
}
export const assetBuffer = async (channelId: string, id: string) => readBuffer((await getAsset(channelId, id)).storageKey);
/** Attaches a file to a scene, or clears it. */
export async function attachToScene(channelId: string, itemId: string, scene: number, slot: "assetId" | "voiceAssetId" | "sfxAssetId", assetId: string | null) {
  if (assetId) {
    const kind = (await getAsset(channelId, assetId)).kind;
    if (slot === "assetId" ? !["image", "video"].includes(kind) : ["image", "video"].includes(kind)) throw new UserError(slot === "assetId" ? "Choose an image or a video for the picture." : "Choose an audio file.");
  }
  await patchScene(channelId, itemId, scene, (s) => { s[slot] = assetId; if (slot === "assetId") s.trim = null; });
}
export async function deleteAsset(channelId: string, id: string, actor: string) {
  const a = await getAsset(channelId, id);
  const used = await db.select({ content: schema.scripts.content, title: schema.items.title }).from(schema.scripts).innerJoin(schema.items, eq(schema.items.id, schema.scripts.itemId)).where(eq(schema.items.channelId, channelId));
  const hit = used.find((u) => u.content.scenes.some((s) => [s.assetId, s.voiceAssetId, s.sfxAssetId, ...(s.layers ?? []).map((l) => l.assetId)].includes(id)));
  if (hit) throw new UserError(`This file is used in "${hit.title}". Remove it from the storyboard first.`);
  await db.delete(schema.assets).where(eq(schema.assets.id, id));
  await storage().remove(a.storageKey);
  await record({ channelId, actor, action: "changed", summary: `Deleted the file "${a.name}"` });
}
