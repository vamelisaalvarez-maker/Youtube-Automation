import { createReadStream } from "node:fs";
import { cp, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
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
import { planOf, planSchema, type Graphic, type Plan } from "@/lib/cinema";
import type { Brand, RenderSpec, Scene, TextTrack } from "@/lib/types";
import type { JobContext } from "@/jobs/queue";
import type { Speech } from "@/providers/voice";
import { getChannel, getItem } from "../channels";
import { LOCKED } from "../ideas";
import { isScriptApproved, latestScript } from "../scripts";
import { inspectRender } from "../studio/qc";
import { SR, effectFor, mixTrack, prepareVoice, synthMusic, synthSfx } from "./audio";
import { cameraMove } from "./camera";
import { canvas, cardLayers, countUp, graphicSvg, textBlock, type Part as CardPart } from "./cards";
import { FONT_DIR } from "./fonts";
import { TAG709, exposureGamma, gradeFilter, toSdr } from "./look";
import { renderOptions } from "./options";
import { speechFor } from "./speech";
import { ASPECTS, LEAD, TAIL, alignWords, buildTimeline, toAss, toCaptions, toChapters } from "./timeline";

/** ffmpeg's own "dissolve" is speckled. A film dissolve is a slow crossfade, so it uses the same blend as a fade over twice the time. */
const XFADE = { fade: "fade", dissolve: "fade", slide: "slideleft", wipe: "wipeleft", push: "smoothleft", dip: "fadeblack" } as const;

export async function render({ job, progress }: JobContext) {
  const channelId = job.channelId!, itemId = job.itemId!;
  const o = renderOptions.parse(job.payload), only = o.scene ?? null;
  if (only != null) o.quality = "draft";
  const [channel, item, script] = await Promise.all([getChannel(channelId), getItem(channelId, itemId), latestScript(itemId)]);
  if (LOCKED.includes(item.status)) throw new UserError("This video is already scheduled or published.");
  if (!script) throw new UserError("Write a script first.");
  const approved = await isScriptApproved(itemId, script);
  if (o.quality === "final" && !approved) throw new UserError("Approve the script before making the final video. A draft render works without approval.");
  if (only != null && !script.content.scenes[only]) throw new UserError("That scene no longer exists.");
  const plan = planOf(item.plan), scale = o.quality === "draft" ? 0.5 : plan.resolution === "2160p" ? 2 : 1;
  const size = ASPECTS[o.aspect].map((n) => Math.round((n * scale) / 2) * 2) as [number, number];
  // One render per video runs at a time, so an older one still "rendering" belonged to a worker that died.
  await db.update(schema.renders).set({ status: "failed", error: "The worker stopped during this render" }).where(and(eq(schema.renders.itemId, itemId), eq(schema.renders.status, "rendering")));
  const [row] = await db.insert(schema.renders).values({ itemId, scriptId: script.id, aspect: o.aspect, quality: o.quality, voiceProvider: channel.brand.voiceProvider, simulated: script.provenance === "simulated", scene: only }).returning();
  if (approved && only == null) await db.update(schema.items).set({ status: "production" }).where(eq(schema.items.id, itemId));
  const dir = await mkdtemp(path.join(os.tmpdir(), "yta-render-"));
  try {
    const out = await produce({ dir, size, scenes: only == null ? script.content.scenes : [script.content.scenes[only]], brand: channel.brand, channelId, channelName: channel.name, o: only == null ? o : { ...o, introOutro: false }, plan, itemId, offset: only ?? 0, title: item.title, progress });
    await progress("Checking picture, sound and file");
    // A failed inspection must not throw away a finished video. The report can be run again.
    const qc = only == null ? await inspectRender(out.file, out.spec, out.captions, channel.brand).catch(() => null) : null;
    const key = `renders/${itemId}/${row.id}.mp4`;
    const hash = createHash("sha256");
    await pipeline(createReadStream(out.file), hash);
    await storage().put(key, createReadStream(out.file), "video/mp4");
    await db.update(schema.renders).set({
      status: "ready", storageKey: key, bytes: (await stat(out.file)).size, sha256: hash.digest("hex"), durationSec: out.duration, captions: out.captions, chapters: out.chapters, usedAssetIds: out.assetIds, spec: out.spec, qc, simulated: script.provenance === "simulated" || out.simulated,
    }).where(eq(schema.renders.id, row.id));
    if (o.quality === "final") {
      await db.update(schema.items).set({ status: "video_ready" }).where(eq(schema.items.id, itemId));
      await notify(channelId, `"${item.title}" is rendered and ready to review`, `/production?item=${itemId}`);
    }
    if (only != null) return `Preview of scene ${only + 1} is ready`;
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
  dir: string; size: [number, number]; scenes: Scene[]; brand: Brand; channelId: string; channelName: string; o: Omit<z.infer<typeof renderOptions>, "scene">; title: string; progress: (t: string) => Promise<void>;
  plan?: Plan; itemId?: string; /** Number of the first scene, when only part of a script is rendered. */ offset?: number;
};
type Timed = { png: string; x: number; y: number; at: number; until: number | null; from?: "left" | "below"; frames?: { pattern: string; rate: number } };
type Part = {
  scene: number | null; heading: string; narration: string; duration: number; transition: Scene["transition"]; chapter: boolean; source?: Scene; speech?: Speech; words: ReturnType<typeof alignWords>; sfx?: string;
  card?: { backdrop: string; parts: CardPart[] }; picture?: { file: string; still: boolean; asset: Asset };
};
type Asset = typeof schema.assets.$inferSelect;
const even = (n: number) => Math.round(n / 2) * 2;
const TO709 = "out_color_matrix=bt709:out_range=tv";

/** When the narrator says the first telling word of a text, or null when it is never said. */
export function cueTime(cue: string, words: { text: string; start: number }[]) {
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""), want = cue.split(/\s+/).map(norm).filter((x) => x.length > 3 || /\d/.test(x));
  let best: { at: number; hits: number } | null = null;
  for (const [i, w] of words.entries()) {
    if (!want.includes(norm(w.text))) continue;
    const near = new Set(words.slice(i, i + want.length + 3).map((x) => norm(x.text))), hits = want.filter((x) => near.has(x)).length;
    if (!best || hits > best.hits) best = { at: w.start, hits };
  }
  return best && best.hits >= Math.min(2, want.length) ? best.at : null;
}

export async function produce({ dir, size, scenes, brand, channelId, channelName, o, title, progress, plan = planSchema.parse({}), itemId, offset = 0 }: Produce) {
  const [w, h] = size, draft = o.quality === "draft", fps = plan.fps, notes: string[] = [];
  const frames = (sec: number) => Math.max(1, Math.round(sec * fps)), snap = (sec: number) => frames(sec) / fps;
  // Working copies are close to lossless, so only the last encode shapes the picture.
  const work = ["-an", "-c:v", "libx264", "-preset", draft ? "ultrafast" : "veryfast", "-crf", draft ? "20" : "10", "-pix_fmt", "yuv420p", "-r", String(fps), "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"];
  const wanted = [...new Set([...scenes.flatMap((s) => [s.assetId, s.voiceAssetId, s.sfxAssetId, ...(s.layers ?? []).map((l) => l.assetId)]), z.uuid().safeParse(o.music).success ? o.music : null].filter((x): x is string => !!x))];
  const assets = new Map((wanted.length ? await db.select().from(schema.assets).where(and(eq(schema.assets.channelId, channelId), inArray(schema.assets.id, wanted))) : []).map((a) => [a.id, a]));
  const missing = wanted.filter((x) => !assets.has(x));
  if (missing.length) throw new UserError("A file used in this script was deleted. Choose another one in the storyboard.");
  const fetched = new Map<string, Promise<string>>();
  const fetchAsset = (id: string) => {
    if (!fetched.has(id)) fetched.set(id, (async () => { const file = path.join(dir, `asset-${id}`); await downloadTo(assets.get(id)!.storageKey, file); return file; })());
    return fetched.get(id)!;
  };

  // 1. Narration sets the length of every scene. "hold" can only make it longer.
  const parts: Part[] = [];
  for (const [i, s] of scenes.entries()) {
    await progress(`Voice: scene ${i + 1} of ${scenes.length}`);
    let speech: Speech | undefined;
    if (s.voiceAssetId) { const file = await fetchAsset(s.voiceAssetId); speech = { file, duration: (await probe(file)).duration }; }
    else if (s.narration.trim()) speech = await speechFor({ text: s.narration, brand, style: plan.voiceStyle, dir, name: `s${i}`, channelId, itemId });
    if (speech && speech.duration < 0.05) throw new Error(`Scene ${i + 1 + offset} produced no speech`);
    if (speech) { const clean = path.join(dir, `voice${i}.wav`); await prepareVoice(speech.file, clean, plan); speech = { ...speech, file: clean }; }
    const asset = s.assetId ? assets.get(s.assetId) : null, fx = effectFor(s.sfx);
    parts.push({
      scene: i + offset, heading: s.heading, narration: s.narration, speech, words: speech ? alignWords(s.narration, speech.duration, speech.words) : [], duration: snap(Math.max(speech ? LEAD + speech.duration + TAIL : 3, s.hold ?? 0)), transition: s.transition, chapter: true, source: s,
      ...(asset ? { picture: { file: await fetchAsset(asset.id), still: asset.kind === "image", asset } } : { card: cardLayers(s, w, h, brand) }), sfx: s.sfxAssetId ? await fetchAsset(s.sfxAssetId) : fx ? await synthSfx(dir, fx) : undefined,
    });
  }
  if (o.introOutro) {
    const bumper = (kind: "intro" | "outro", heading: string, line: string): Part => ({ scene: null, heading, narration: "", words: [], duration: snap(kind === "intro" ? 2 : 4), transition: "fade", chapter: false, card: cardLayers({ heading, onScreenText: [line], visual: "title" }, w, h, brand) });
    // Placed after the hook, so the video opens on its strongest line.
    parts.splice(Math.min(1, parts.length), 0, bumper("intro", channelName, brand.tagline));
    parts.push(bumper("outro", channelName, brand.tagline || title));
  }
  const tl = buildTimeline(parts), spec: RenderSpec["scenes"] = [];

  /** Draws a graphic and cuts it to its own size, so laying it over the picture stays quick. */
  let drawn = 0;
  const draw = async (svg: string) => {
    const file = path.join(dir, `g${drawn++}.png`);
    const r = await sharp(Buffer.from(svg)).trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 1 }).png().toFile(file);
    return { png: file, x: Math.abs(r.trimOffsetLeft ?? 0), y: Math.abs(r.trimOffsetTop ?? 0) };
  };
  /** Fills the frame from any source shape. When that would cut away more than half, the picture sits on a soft copy of itself, unless someone chose what to keep in view or it is a large photo, which can be cropped around its subject. */
  const cover = (sw: number, sh: number, focus: Scene["focus"], photo = false) => { const lost = 1 - Math.min(sw / sh, w / h) / Math.max(sw / sh, w / h); return { fill: lost < 0.55 || !!focus || (photo && Math.max(w / sw, h / sh) <= 1.5), factor: Math.max(w / sw, h / sh), fit: Math.min(w / sw, h / sh) }; };

  // 2. One picture track for each scene: footage or card, camera move, look, B-roll, graphics.
  const files: string[] = [];
  for (const [i, p] of parts.entries()) {
    await progress(`Building scene ${i + 1} of ${parts.length}`);
    const file = path.join(dir, `part${i}.mkv`), n = frames(p.duration), d = (n / fps).toFixed(4), s = p.source, inputs: string[] = [], chains: string[] = [], onTop: Timed[] = [];
    let k = 0, upscale = 1, loops = false;
    const add = (...args: string[]) => { inputs.push(...args); return k++; };
    const footage = async (file: string, a: Asset, still: boolean, len: number, tag: string, frame: [number, number], move: { shot: Scene["shot"]; focus: Scene["focus"]; trim: number; punch: boolean }) => {
      const [fw, fh] = frame, count = frames(len), look = gradeFilter(s?.grade ?? plan.grade, plan.gradeStrength, plan.matchExposure ? await exposureGamma(file, move.shot, s?.grade ?? plan.grade, still) : 1, plan.grain && !draft), focus = move.focus ?? { x: 0.5, y: 0.5 };
      const finish = `${look ? `${look},` : ""}scale=${TO709},format=yuv420p,setsar=1`;
      if (still) {
        const meta = await sharp(file, { limitInputPixels: 80_000_000 }).metadata(), turned = (meta.orientation ?? 1) >= 5, sw = (turned ? meta.height : meta.width) ?? fw, sh = (turned ? meta.width : meta.height) ?? fh, c = cover(sw, sh, move.focus, a.source !== "Upload");
        // Zooming a larger picture avoids the visible jitter of whole-pixel steps.
        const over = w * h > 4e6 ? 1.5 : 2, W = even(fw * over), H = even(fh * over), png = path.join(dir, `${tag}.png`), base = sharp(file, { limitInputPixels: 80_000_000 }).rotate();
        const cam = cameraMove(move.shot?.movement ?? "push_in", count, focus, { fps, punch: move.punch && len > 9, gentle: !move.shot });
        if (c.fill) {
          const r = Math.max(W / sw, H / sh), rw = Math.max(W, Math.round(sw * r)), rh = Math.max(H, Math.round(sh * r)), left = Math.round(Math.min(Math.max(focus.x * rw - W / 2, 0), rw - W)), topAt = Math.round(Math.min(Math.max(focus.y * rh - H / 2, 0), rh - H));
          await (move.focus ? base.resize(rw, rh, { fit: "fill" }).extract({ left, top: topAt, width: W, height: H }) : base.resize(W, H, { fit: "cover", position: "attention" })).png({ compressionLevel: 2 }).toFile(png);
        } else {
          const back = await base.clone().resize(W, H, { fit: "cover" }).blur(40 * over).modulate({ brightness: 0.55 }).png().toBuffer();
          await sharp(back).composite([{ input: await base.clone().resize(W, H, { fit: "inside" }).png().toBuffer() }]).png({ compressionLevel: 2 }).toFile(png);
        }
        upscale = Math.max(upscale, (c.fill ? c.factor : c.fit) * cam.peak * (fw / w));
        const inp = add("-i", png);
        chains.push(`[${inp}:v]zoompan=z='${cam.z}':x='${cam.x}':y='${cam.y}':d=${count}:s=${fw}x${fh}:fps=${fps},${finish}[${tag}]`);
      } else {
        const v = (await probe(file)).video, dur = Math.max(0.1, (a.durationSec ?? len) - move.trim), sw = v?.width ?? fw, sh = v?.height ?? fh, c = cover(sw, sh, move.focus), slow = dur < len && len / dur <= 1.3 ? len / dur : 1;
        if (dur * slow < len - 0.05) loops = true;
        upscale = Math.max(upscale, (c.fill ? c.factor : c.fit) * (fw / w));
        const inp = add(...(loops ? ["-stream_loop", "-1"] : []), ...(move.trim ? ["-ss", String(move.trim)] : []), "-i", file);
        const start = `[${inp}:v]setpts=${slow.toFixed(4)}*(PTS-STARTPTS),${toSdr(v?.color_transfer)}fps=${fps},trim=0:${len.toFixed(3)}`;
        if (c.fill) chains.push(`${start},scale=${fw}:${fh}:force_original_aspect_ratio=increase:flags=lanczos,crop=${fw}:${fh}:x='(iw-ow)*${focus.x}':y='(ih-oh)*${focus.y}',${finish}[${tag}]`);
        else chains.push(`${start},split=2[${tag}a][${tag}b]`, `[${tag}a]scale=${fw}:${fh}:force_original_aspect_ratio=increase,crop=${fw}:${fh},gblur=sigma=30,eq=brightness=-0.12[${tag}c]`, `[${tag}b]scale=${fw}:${fh}:force_original_aspect_ratio=decrease:flags=lanczos[${tag}d]`, `[${tag}c][${tag}d]overlay=(W-w)/2:(H-h)/2,${finish}[${tag}]`);
      }
    };
    // Base picture
    let v = "base";
    if (p.picture) await footage(p.picture.file, p.picture.asset, p.picture.still, p.duration, "base", [w, h], { shot: s?.shot, focus: s?.focus, trim: s?.trim ?? 0, punch: plan.punchIns });
    else {
      const card = p.card!, back = path.join(dir, `back${i}.png`), still = !plan.animate;
      await sharp(Buffer.from(canvas(w, h, still ? card.backdrop + card.parts.map((x) => x.svg).join("") : card.backdrop))).resize(even(w * 1.5), even(h * 1.5)).png({ compressionLevel: 2 }).toFile(back);
      const cam = cameraMove(still ? "push_in" : i % 2 ? "dolly" : "push_in", n, { x: 0.5, y: 0.5 }, { fps, punch: false, gentle: still }), inp = add("-i", back);
      chains.push(`[${inp}:v]zoompan=z='${cam.z}':x='${cam.x}':y='${cam.y}':d=${n}:s=${w}x${h}:fps=${fps},scale=${TO709},format=yuv420p,setsar=1[base]`);
      if (!still) {
        // Items arrive when the narrator reaches them. Lines that are never spoken come in evenly, early in the scene.
        const heads = card.parts.filter((x) => !x.cue).length, spread = Math.min(1.1, (p.duration * 0.55) / Math.max(1, card.parts.length));
        let last = 0;
        for (const [j, x] of card.parts.entries()) {
          const said = x.cue && j >= heads ? cueTime(x.cue, p.words) : null, at = Math.min(Math.max(said != null ? said + LEAD - 0.15 : j < heads ? 0.1 + j * 0.18 : last + spread, j ? last + 0.12 : 0), Math.max(0.1, p.duration * 0.8));
          last = at;
          const steps = x.count ? countUp(x.count.text) : null, base = await draw(canvas(w, h, x.svg));
          if (steps) {
            const meta = await sharp(base.png).metadata(), padW = Math.min(w, Math.round((meta.width ?? w) * 1.12)), run = `n${i}_${j}_`;
            for (const [q, t] of steps.entries()) await sharp(Buffer.from(canvas(w, h, textBlock({ size: x.count!.size, lines: [t] }, x.count!.x, x.count!.y, x.count!.fill, { weight: 800 })))).extract({ left: base.x, top: base.y, width: Math.min(padW, w - base.x), height: Math.min((meta.height ?? h) + 4, h - base.y) }).png().toFile(path.join(dir, `${run}${String(q).padStart(3, "0")}.png`));
            onTop.push({ ...base, at, until: null, frames: { pattern: path.join(dir, `${run}%03d.png`), rate: 16 } });
          } else onTop.push({ ...base, at, until: null, from: x.from });
        }
      }
    }
    // B-roll over the narration
    for (const [j, l] of (s?.layers ?? []).entries()) {
      const at = Math.min(l.at, Math.max(0, p.duration - 0.5)), len = snap(Math.min(l.duration, p.duration - at)), a = assets.get(l.assetId)!, inset = l.mode === "inset", portrait = h > w, box: [number, number] = inset ? (portrait ? [even(w * 0.84), even(w * 0.84 * 0.5625)] : [even(w * 0.4), even(h * 0.4)]) : [w, h];
      if (len < 0.4) continue;
      await footage(await fetchAsset(a.id), a, a.kind === "image", len, `l${j}`, box, { shot: null, focus: null, trim: 0, punch: false });
      const fade = Math.min(0.25, len / 4), spot = inset ? (portrait ? `x=(W-w)/2:y=H*0.12` : `x=W-w-W*0.05:y=H*0.09`) : "x=0:y=0";
      chains.push(`[l${j}]format=yuva420p,fade=t=in:d=${fade}:alpha=1,fade=t=out:st=${(len - fade).toFixed(3)}:d=${fade}:alpha=1,setpts=PTS+${at.toFixed(3)}/TB[lf${j}]`, `[${v}][lf${j}]overlay=${spot}:eof_action=pass[ov${j}]`);
      v = `ov${j}`;
    }
    // Graphics
    for (const g of (s?.graphics ?? []) as Graphic[]) {
      if (!g.text.trim() && g.kind !== "subscribe") continue;
      const life = { lower_third: 4.5, keyword: 2.4, callout: 4, subscribe: 4 }[g.kind], said = g.at ?? (() => { const t = cueTime(g.text, p.words); return t != null ? t + LEAD - 0.1 : g.kind === "lower_third" ? 0.6 : p.duration * 0.4; })(), at = Math.max(0, Math.min(said, p.duration - Math.min(life, p.duration) * 0.7));
      onTop.push({ ...(await draw(graphicSvg(g, w, h, brand))), at, until: Math.min(p.duration, at + life), from: g.kind === "keyword" ? "below" : "left" });
    }
    if (onTop.length) { chains.push(`[${v}]format=yuv444p[g0]`); v = "g0"; }
    for (const [j, g] of onTop.entries()) {
      const inp = g.frames ? add("-framerate", String(g.frames.rate), "-i", g.frames.pattern) : add("-loop", "1", "-framerate", String(fps), "-t", d, "-i", g.png), at = g.at.toFixed(3), run = Math.round(Math.min(w, h) * 0.045), ease = `if(lt(t,${(g.at + 0.45).toFixed(3)}),${run}*pow(1-max(0,t-${at})/0.45,3),0)`;
      const time = g.frames ? `fps=${fps},tpad=stop_mode=clone:stop_duration=${d},setpts=PTS+${at}/TB,` : "";
      chains.push(`[${inp}:v]scale=${TO709},format=yuva444p,${time}fade=t=in:st=${at}:d=${g.frames ? 0.12 : 0.35}:alpha=1${g.until != null && g.until < p.duration ? `,fade=t=out:st=${(g.until - 0.3).toFixed(3)}:d=0.3:alpha=1` : ""}[gi${j}]`,
        `[${v}][gi${j}]overlay=format=yuv444:x='${g.x}${g.from === "left" ? `-${ease}` : ""}':y='${g.y}${g.from === "below" ? `+${ease}` : ""}':eof_action=repeat[g${j + 1}]`);
      v = `g${j + 1}`;
    }
    chains.push(`[${v}]format=yuv420p,${TAG709}[v]`);
    await ffmpeg([...inputs, "-filter_complex", chains.join(";"), "-map", "[v]", "-frames:v", String(n), ...work, "-f", "matroska", file], dir);
    files.push(file);
    spec.push({
      scene: p.scene, heading: p.heading, start: tl.clips[i].start, duration: p.duration, visual: p.picture ? (p.picture.still ? "image" : "video") : s?.visual ?? "title", aiVideo: !!p.picture && !p.picture.still && p.picture.asset.aiGenerated, upscale: Math.round((p.picture || s?.layers?.length ? upscale / (draft ? 0.5 : 1) : 1) * 100) / 100, loops,
      text: [...(p.picture ? [] : [p.heading, ...(s?.onScreenText ?? [])]), ...(s?.graphics ?? []).map((g) => g.text)].filter(Boolean), narration: p.speech?.duration ?? 0,
    });
  }

  // 3. Captions follow the finished timeline.
  const captions: TextTrack = [];
  parts.forEach((p, i) => { if (p.speech && p.narration.trim()) captions.push(...toCaptions(p.words, tl.clips[i].start + LEAD, h > w ? 24 : 40)); });
  const burn = o.burnCaptions && captions.length > 0;
  if (burn) { await writeFile(path.join(dir, "captions.ass"), toAss(captions, size)); await cp(FONT_DIR, path.join(dir, "fonts"), { recursive: true }); }

  // 4. Sound is placed on the finished timeline, mixed, then set to YouTube's playback level.
  await progress("Mixing sound");
  const music = o.music === "none" ? null : z.uuid().safeParse(o.music).success ? await fetchAsset(o.music) : await synthMusic(dir, (["ambient", "warm", "pulse", "tension"] as const).find((m) => m === o.music) ?? "ambient");
  const master = await mixTrack({ dir, duration: tl.duration, plan, music, voices: parts.flatMap((p, i) => (p.speech ? [{ file: p.speech.file, at: tl.clips[i].start + LEAD }] : [])), effects: parts.flatMap((p, i) => (p.sfx ? [{ file: p.sfx, at: Math.max(0, tl.clips[i].start - (effectFor(p.source?.sfx ?? "") === "riser" ? 1.85 : 0)) }] : [])) });

  // 5. Join and encode once.
  await progress("Joining scenes");
  const chains: string[] = files.map((_, i) => `[${i}:v]settb=AVTB,setpts=PTS-STARTPTS[v${i}]`);
  let v = "v0";
  for (let i = 1; i < files.length; i++) {
    const c = tl.clips[i];
    chains.push(c.overlap === 0 ? `[${v}][v${i}]concat=n=2:v=1:a=0,settb=AVTB[x${i}]` : `[${v}][v${i}]xfade=transition=${XFADE[c.transition as keyof typeof XFADE]}:duration=${c.overlap.toFixed(3)}:offset=${c.start.toFixed(3)}[x${i}]`);
    v = `x${i}`;
  }
  const calm = Math.min(0.5, tl.duration / 6), preview = scenes.length === 1 && !o.introOutro;
  chains.push(`[${v}]${preview ? "" : `fade=t=out:st=${(tl.duration - calm).toFixed(3)}:d=${calm.toFixed(3)},`}${burn ? "subtitles=captions.ass:fontsdir=fonts," : ""}${TAG709},format=yuv420p[vout]`);
  const big = w * h > 4e6, colour = ["-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-r", String(fps), "-g", String(fps * 2)];
  const enc = draft ? ["-c:v", "libx264", "-preset", "ultrafast", "-crf", "26"] : plan.codec === "h265" ? ["-c:v", "libx265", "-preset", "fast", "-crf", big ? "22" : "20", "-tag:v", "hvc1", "-x265-params", "log-level=error"] : ["-c:v", "libx264", "-preset", big ? "fast" : "medium", "-profile:v", "high", "-crf", big ? "20" : "18", "-bf", "2"];
  const file = path.join(dir, "final.mp4");
  await ffmpeg([...files.flatMap((f) => ["-i", f]), "-i", master, "-filter_complex", chains.join(";"), "-map", "[vout]", "-map", `${files.length}:a`, ...enc, ...colour, "-c:a", "aac", "-b:a", draft ? "160k" : "256k", "-ar", String(SR), "-movflags", "+faststart", "-t", tl.duration.toFixed(3), file], dir);
  await progress("Checking the finished file");
  const info = await probe(file);
  if (!info.video || !info.audio || Math.abs(info.duration - tl.duration) > 1) throw new Error(`The finished video failed its check: expected ${tl.duration.toFixed(1)} seconds with sound, got ${info.duration.toFixed(1)}`);
  if (big) notes.push("Text and built-in graphics are drawn at full 4K. Footage below 4K is enlarged, which adds no detail.");
  return {
    file, duration: info.duration, captions, assetIds: wanted, simulated: [...assets.values()].some((a) => a.simulated), spec: { width: w, height: h, fps, codec: draft ? "h264" : plan.codec, grade: plan.grade, captions: burn, music: o.music, scenes: spec, notes } satisfies RenderSpec,
    chapters: o.aspect === "16:9" ? toChapters(parts.flatMap((p, i) => (p.chapter ? [{ heading: p.heading, start: tl.clips[i].start }] : [])), tl.duration) : [],
  };
}
