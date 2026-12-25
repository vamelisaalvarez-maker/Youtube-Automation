import { createReadStream } from "node:fs";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { and, eq, inArray } from "drizzle-orm";
import sharp from "sharp";
import { z } from "zod";
import { db, schema } from "@/db";
import { record, notify } from "@/lib/activity";
import { UserError, errorText } from "@/lib/errors";
import { ffmpeg, probe } from "@/lib/proc";
import { downloadTo, storage } from "@/lib/storage";
import type { Brand, Scene, TextTrack } from "@/lib/types";
import type { JobContext } from "@/jobs/queue";
import { applyPronunciations, voiceFor, type Speech } from "@/providers/voice";
import { getChannel, getItem } from "../channels";
import { LOCKED } from "../ideas";
import { isScriptApproved, latestScript } from "../scripts";
import { renderCard } from "./cards";
import { ASPECTS, LEAD, TAIL, alignWords, buildTimeline, toAss, toCaptions, toChapters } from "./timeline";

export const renderOptions = z.object({
  aspect: z.enum(["16:9", "9:16", "1:1", "4:5"]), quality: z.enum(["draft", "final"]), burnCaptions: z.boolean().default(true),
  music: z.string().default("none"), introOutro: z.boolean().default(true),
});
const FPS = 30, SR = 48000;
const XFADE = { fade: "fade", dissolve: "dissolve", slide: "slideleft", wipe: "wipeleft" } as const;

export async function render({ job, progress }: JobContext) {
  const channelId = job.channelId!, itemId = job.itemId!;
  const o = renderOptions.parse(job.payload);
  const [channel, item, script] = await Promise.all([getChannel(channelId), getItem(channelId, itemId), latestScript(itemId)]);
  if (LOCKED.includes(item.status)) throw new UserError("This video is already scheduled or published.");
  if (!script) throw new UserError("Write a script first.");
  const approved = await isScriptApproved(itemId, script);
  if (o.quality === "final" && !approved) throw new UserError("Approve the script before making the final video. A draft render works without approval.");
  const scale = o.quality === "draft" ? 0.5 : 1;
  const size = ASPECTS[o.aspect].map((n) => Math.round((n * scale) / 2) * 2) as [number, number];
  // One render per video runs at a time, so an older one still "rendering" belonged to a worker that died.
  await db.update(schema.renders).set({ status: "failed", error: "The worker stopped during this render" }).where(and(eq(schema.renders.itemId, itemId), eq(schema.renders.status, "rendering")));
  const [row] = await db.insert(schema.renders).values({ itemId, scriptId: script.id, aspect: o.aspect, quality: o.quality, voiceProvider: channel.brand.voiceProvider, simulated: script.provenance === "simulated" }).returning();
  if (approved) await db.update(schema.items).set({ status: "production" }).where(eq(schema.items.id, itemId));
  const dir = await mkdtemp(path.join(os.tmpdir(), "yta-render-"));
  try {
    const out = await produce({ dir, size, scenes: script.content.scenes, brand: channel.brand, channelId, channelName: channel.name, o, title: item.title, progress });
    const key = `renders/${itemId}/${row.id}.mp4`;
    const hash = createHash("sha256");
    await pipeline(createReadStream(out.file), hash);
    await storage().put(key, createReadStream(out.file), "video/mp4");
    await db.update(schema.renders).set({
      status: "ready", storageKey: key, bytes: (await stat(out.file)).size, sha256: hash.digest("hex"), durationSec: out.duration, captions: out.captions, chapters: out.chapters, usedAssetIds: out.assetIds,
    }).where(eq(schema.renders.id, row.id));
    if (o.quality === "final") {
      await db.update(schema.items).set({ status: "video_ready" }).where(eq(schema.items.id, itemId));
      await notify(channelId, `"${item.title}" is rendered and ready to review`, `/production?item=${itemId}`);
    }
    await record({ channelId, itemId, actor: "Automation", action: "generated", summary: `Rendered a ${o.quality} ${o.aspect} video for "${item.title}"` });
    return `${o.quality === "final" ? "Final" : "Draft"} video ready (${Math.round(out.duration)} seconds)`;
  } catch (e) {
    await db.update(schema.renders).set({ status: "failed", error: errorText(e) }).where(eq(schema.renders.id, row.id));
    throw e;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

type Produce = {
  dir: string; size: [number, number]; scenes: Scene[]; brand: Brand; channelId: string; channelName: string; o: z.infer<typeof renderOptions>; title: string; progress: (t: string) => Promise<void>;
};
export async function produce({ dir, size, scenes, brand, channelId, channelName, o, title, progress }: Produce) {
  const [w, h] = size, enc = ["-c:v", "libx264", "-preset", o.quality === "draft" ? "ultrafast" : "medium", "-pix_fmt", "yuv420p", "-r", String(FPS)];
  const wanted = [...new Set([...scenes.flatMap((s) => [s.assetId, s.voiceAssetId, s.sfxAssetId]), z.uuid().safeParse(o.music).success ? o.music : null].filter((x): x is string => !!x))];
  const assets = new Map((wanted.length ? await db.select().from(schema.assets).where(and(eq(schema.assets.channelId, channelId), inArray(schema.assets.id, wanted))) : []).map((a) => [a.id, a]));
  const missing = wanted.filter((x) => !assets.has(x));
  if (missing.length) throw new UserError("A file used in this script was deleted. Choose another one in the storyboard.");
  const fetchAsset = async (id: string) => {
    const a = assets.get(id)!, file = path.join(dir, `asset-${id}`);
    await downloadTo(a.storageKey, file);
    return file;
  };

  // 1. Narration sets the length of every scene.
  const needsVoice = scenes.some((s) => s.narration.trim() && !s.voiceAssetId);
  const voice = needsVoice ? await voiceFor(brand) : null;
  type Part = { heading: string; still?: string; clip?: string; audio?: string; sfx?: string; speech?: Speech; narration: string; duration: number; transition: Scene["transition"]; chapter: boolean };
  const parts: Part[] = [];
  for (const [i, s] of scenes.entries()) {
    await progress(`Voice and visuals: scene ${i + 1} of ${scenes.length}`);
    const n = `s${i}`;
    let speech: Speech | undefined;
    if (s.voiceAssetId) { const file = await fetchAsset(s.voiceAssetId); speech = { file, duration: (await probe(file)).duration }; }
    else if (s.narration.trim()) speech = await voice!.speak({ text: applyPronunciations(s.narration, brand.pronunciations), voiceId: brand.voiceId, speed: brand.voiceSpeed, dir, name: n });
    if (speech && speech.duration < 0.05) throw new Error(`Scene ${i + 1} produced no speech`);
    const part: Part = { heading: s.heading, narration: s.narration, speech, audio: speech?.file, duration: speech ? LEAD + speech.duration + TAIL : 3, transition: s.transition, chapter: true };
    const asset = s.assetId ? assets.get(s.assetId) : null;
    if (asset?.kind === "video") part.clip = await fetchAsset(asset.id);
    else if (asset?.kind === "image") {
      // Decoding through sharp normalizes the format and strips metadata.
      part.still = path.join(dir, `${n}.png`);
      await sharp(await fetchAsset(asset.id), { limitInputPixels: 80_000_000 }).rotate().resize(w, h, { fit: "cover", position: "attention" }).png().toFile(part.still);
    } else { part.still = path.join(dir, `${n}.png`); await renderCard(s, w, h, brand, part.still); }
    if (s.sfxAssetId) part.sfx = await fetchAsset(s.sfxAssetId);
    else if (/whoosh|swoosh|swipe/i.test(s.sfx)) part.sfx = await synthSfx(dir, "whoosh");
    else if (/pop|click|ding|chime/i.test(s.sfx)) part.sfx = await synthSfx(dir, "pop");
    parts.push(part);
  }
  if (o.introOutro) {
    const bumper = async (name: string, heading: string, line: string): Promise<Part> => {
      const still = path.join(dir, `${name}.png`);
      await renderCard({ heading, onScreenText: [line], visual: "title" }, w, h, brand, still);
      return { heading, still, narration: "", duration: name === "intro" ? 2 : 4, transition: "fade", chapter: false };
    };
    // Placed after the hook, so the video opens on its strongest line.
    parts.splice(Math.min(1, parts.length), 0, await bumper("intro", channelName, brand.tagline));
    parts.push(await bumper("outro", channelName, brand.tagline || title));
  }
  const tl = buildTimeline(parts);

  // 2. One normalized clip per scene, so joining them can't fail on mixed formats.
  const files: string[] = [];
  for (const [i, p] of parts.entries()) {
    await progress(`Building scene ${i + 1} of ${parts.length}`);
    const file = path.join(dir, `part${i}.mp4`), frames = Math.max(1, Math.round(p.duration * FPS)), d = (frames / FPS).toFixed(3);
    const zoom = i % 2 ? `1.06-0.06*on/${frames}` : `1+0.06*on/${frames}`;
    const video = p.clip
      ? { input: ["-stream_loop", "-1", "-t", d, "-i", p.clip], filter: `[0:v]fps=${FPS},scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1,format=yuv420p[v]` }
      // Zooming a larger image avoids the visible jitter of whole-pixel steps.
      : { input: ["-i", p.still!], filter: `[0:v]scale=${w * 2}:${h * 2},zoompan=z='${zoom}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${w}x${h}:fps=${FPS},setsar=1,format=yuv420p[v]` };
    const inputs = [...video.input, "-f", "lavfi", "-t", d, "-i", `anullsrc=r=${SR}:cl=stereo`];
    const mix = ["[1:a]"], chains = [video.filter];
    let k = 2;
    if (p.audio) { inputs.push("-i", p.audio); chains.push(`[${k++}:a]aresample=${SR},aformat=channel_layouts=stereo,adelay=${Math.round(LEAD * 1000)}:all=1[n]`); mix.push("[n]"); }
    if (p.sfx) { inputs.push("-i", p.sfx); chains.push(`[${k++}:a]aresample=${SR},aformat=channel_layouts=stereo,volume=0.35[x]`); mix.push("[x]"); }
    chains.push(`${mix.join("")}amix=inputs=${mix.length}:duration=first:normalize=0[a]`);
    await ffmpeg([...inputs, "-filter_complex", chains.join(";"), "-map", "[v]", "-map", "[a]", "-t", d, ...enc, "-crf", "16", "-c:a", "pcm_s16le", "-f", "matroska", file]);
    files.push(file);
  }

  // 3. Captions follow the finished timeline.
  const captions: TextTrack = [];
  parts.forEach((p, i) => { if (p.speech && p.narration.trim()) captions.push(...toCaptions(alignWords(p.narration, p.speech.duration, p.speech.words), tl.clips[i].start + LEAD, h > w ? 26 : 44)); });
  if (o.burnCaptions && captions.length) await writeFile(path.join(dir, "captions.ass"), toAss(captions, size));

  // 4. Join, music under the voice, loudness for YouTube, encode.
  await progress("Joining scenes and mixing sound");
  const chains: string[] = [];
  files.forEach((_, i) => chains.push(`[${i}:v]settb=AVTB,setpts=PTS-STARTPTS[v${i}]`, `[${i}:a]asetpts=PTS-STARTPTS[a${i}]`));
  let v = "v0", a = "a0";
  for (let i = 1; i < files.length; i++) {
    const c = tl.clips[i];
    if (c.overlap === 0) chains.push(`[${v}][${a}][v${i}][a${i}]concat=n=2:v=1:a=1[jv${i}][ja${i}]`, `[jv${i}]settb=AVTB[xv${i}]`, `[ja${i}]anull[xa${i}]`);
    else chains.push(`[${v}][v${i}]xfade=transition=${XFADE[c.transition as keyof typeof XFADE]}:duration=${c.overlap.toFixed(3)}:offset=${c.start.toFixed(3)}[xv${i}]`, `[${a}][a${i}]acrossfade=d=${c.overlap.toFixed(3)}:c1=tri:c2=tri[xa${i}]`);
    v = `xv${i}`; a = `xa${i}`;
  }
  chains.push(o.burnCaptions && captions.length ? `[${v}]subtitles=captions.ass[vout]` : `[${v}]null[vout]`);
  const inputs = files.flatMap((f) => ["-i", f]);
  const music = o.music === "none" ? null : o.music === "ambient" ? await synthMusic(dir) : await fetchAsset(o.music);
  if (music) {
    inputs.push("-stream_loop", "-1", "-i", music);
    chains.push(`[${files.length}:a]aresample=${SR},aformat=channel_layouts=stereo,atrim=0:${tl.duration.toFixed(3)},volume=0.22,afade=t=in:d=1.5,afade=t=out:st=${Math.max(0, tl.duration - 2.5).toFixed(3)}:d=2.5[m]`,
      `[${a}]asplit=2[voice][key]`, `[m][key]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=400[ducked]`, `[voice][ducked]amix=inputs=2:duration=first:normalize=0[mixed]`);
    a = "mixed";
  }
  chains.push(`[${a}]loudnorm=I=-14:TP=-1.5:LRA=11,aresample=${SR}[aout]`);
  const file = path.join(dir, "final.mp4");
  await ffmpeg([...inputs, "-filter_complex", chains.join(";"), "-map", "[vout]", "-map", "[aout]", ...enc, "-crf", o.quality === "draft" ? "28" : "19", "-c:a", "aac", "-b:a", "192k", "-ar", String(SR), "-movflags", "+faststart", "-t", tl.duration.toFixed(3), file], dir);
  await progress("Checking the finished file");
  const info = await probe(file);
  if (!info.video || !info.audio || Math.abs(info.duration - tl.duration) > 1) throw new Error(`The finished video failed its check: expected ${tl.duration.toFixed(1)} seconds with sound, got ${info.duration.toFixed(1)}`);
  return { file, duration: info.duration, captions, chapters: o.aspect === "16:9" ? toChapters(parts.flatMap((p, i) => (p.chapter ? [{ heading: p.heading, start: tl.clips[i].start }] : [])), tl.duration) : [], assetIds: wanted };
}

/** Simple generated sounds. They belong to the user, so no licence is needed. */
async function synthSfx(dir: string, kind: "whoosh" | "pop") {
  const file = path.join(dir, `${kind}.wav`);
  if (await stat(file).catch(() => null)) return file;
  const [src, af] = kind === "whoosh"
    ? [`anoisesrc=d=0.6:c=pink:r=${SR}:a=0.6`, "bandpass=f=900:w=700,afade=t=in:d=0.25:curve=qsin,afade=t=out:st=0.25:d=0.35"]
    : [`sine=f=880:d=0.18:r=${SR}`, "afade=t=out:st=0.02:d=0.16,volume=0.8"];
  await ffmpeg(["-f", "lavfi", "-i", src, "-af", af, file]);
  return file;
}
async function synthMusic(dir: string) {
  const file = path.join(dir, "music.wav");
  // Four soft chords (Am7, Fmaj7, C, G), four seconds each.
  const chords = [[110, 164.81, 220, 261.63, 392], [87.31, 174.61, 220, 261.63, 329.63], [130.81, 196, 261.63, 329.63, 392], [98, 146.83, 196, 246.94, 293.66]];
  const voices = chords.map((c, i) => `(${c.map((f, k) => `${(0.13 - k * 0.018).toFixed(3)}*sin(2*PI*${f}*t)*(1+0.15*sin(2*PI*${0.2 + k * 0.07}*t))`).join("+")})*between(mod(t,16),${i * 4},${i * 4 + 4})*sin(PI*mod(t,4)/4)`).join("+");
  await ffmpeg(["-f", "lavfi", "-i", `aevalsrc='${voices}':d=32:s=${SR}`, "-af", "lowpass=f=1400,aecho=0.8:0.6:180|320:0.25|0.18", "-ac", "2", file]);
  return file;
}
