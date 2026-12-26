import { and, eq } from "drizzle-orm";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { db, schema } from "@/db";
import { UserError } from "@/lib/errors";
import { clock } from "@/lib/format";
import { probe, run } from "@/lib/proc";
import { downloadTo } from "@/lib/storage";
import type { Brand, QcFinding, QcReport, RenderSpec, TextTrack } from "@/lib/types";
import type { JobContext } from "@/jobs/queue";
import { getChannel, getItem } from "../channels";
import { loudness } from "../render/audio";

const rate = (r?: string) => { const [a, b] = (r ?? "0/1").split("/").map(Number); return b ? a / b : 0; };
/** Everything FFmpeg wrote, whether or not the file was damaged. */
const listen = (args: string[]) => run("sh", ["-c", 'ffmpeg "$@" 2>&1 || true', "sh", "-hide_banner", "-nostdin", "-nostats", ...args], { timeoutMs: 30 * 60_000 });
const spans = (log: string, re: RegExp) => [...log.matchAll(re)].map((m) => ({ start: Number(m[1]), length: Number(m[2]) }));
const luminance = (hex: string) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

export type Measured = {
  width: number; height: number; fps: number; codec: string; colour: string; duration: number; videoSec: number; audioSec: number; hasAudio: boolean; lufs: number | null; peak: number | null;
  black: { start: number; length: number }[]; frozen: { start: number; length: number }[]; silent: { start: number; length: number }[]; jumps: { at: number; by: number }[]; flicker: { at: number }[]; blur: number | null; dark: number; clippedWhite: number; damaged: string[];
};
export async function measure(file: string): Promise<Measured> {
  const info = await probe(file), small = "scale=320:-2:flags=bilinear,format=yuv420p";
  const [picture, sound, level] = await Promise.all([
    // Every frame is decoded, so a damaged one can't hide. Flicker needs all frames too.
    listen(["-loglevel", "info", "-i", file, "-an", "-vf", `split=2[a][b];[a]${small},blackdetect=d=0.4:pix_th=0.06,freezedetect=n=-62dB:d=4,signalstats,metadata=print:key=lavfi.signalstats.YAVG,nullsink;[b]fps=1,scale=640:-2,format=yuv420p,blurdetect=block_width=32:block_height=32:block_pct=30,metadata=print:key=lavfi.blur,signalstats,metadata=print:key=lavfi.signalstats.YHIGH`, "-f", "null", "-"]),
    info.audio ? listen(["-loglevel", "info", "-i", file, "-vn", "-af", "silencedetect=n=-48dB:d=1.5,ebur128=metadata=1,ametadata=print:key=lavfi.r128.S", "-f", "null", "-"]) : "",
    info.audio ? loudness(file) : { lufs: null, peak: null },
  ]);
  const series = (log: string, key: string) => [...log.matchAll(new RegExp(`pts_time:([\\d.]+)[^\\n]*\\n[^\\n]*${key}=(-?[\\d.]+)`, "g"))].map((m) => ({ at: Number(m[1]), v: Number(m[2]) }));
  const luma = series(picture, "lavfi\\.signalstats\\.YAVG"), flicker: { at: number }[] = [];
  // Flicker is brightness going up and down frame by frame. A cut or a fade only goes one way.
  let swings = 0;
  for (let i = 2; i < luma.length; i++) {
    const a = luma[i - 1].v - luma[i - 2].v, b = luma[i].v - luma[i - 1].v;
    if (a * b < 0 && Math.min(Math.abs(a), Math.abs(b)) > 2.5) { if (++swings === 5 && (!flicker.length || luma[i].at - flicker.at(-1)!.at > 2)) flicker.push({ at: luma[i].at }); } else swings = 0;
  }
  const short = series(sound, "lavfi\\.r128\\.S").filter((_, i) => i % 10 === 0).filter((x) => x.v > -50), jumps: { at: number; by: number }[] = [];
  for (let i = 3; i < short.length; i++) { const by = short[i].v - short[i - 3].v; if (short[i - 3].at > 3 && by > 9 && (!jumps.length || short[i].at - jumps.at(-1)!.at > 4)) jumps.push({ at: short[i].at, by }); }
  const blurs = series(picture, "lavfi\\.blur").map((x) => x.v).filter((x) => x > 0).sort((a, b) => a - b), high = series(picture, "lavfi\\.signalstats\\.YHIGH").map((x) => x.v);
  const end = info.duration, num = (s?: string) => (s ? Number(s) : end);
  return {
    width: info.video?.width ?? 0, height: info.video?.height ?? 0, fps: rate(info.video?.r_frame_rate), codec: info.video?.codec_name ?? "none", colour: info.video?.color_space ?? "", duration: end, videoSec: num(info.video?.duration), audioSec: num(info.audio?.duration), hasAudio: !!info.audio, ...level,
    black: spans(picture, /black_start:([\d.]+) black_end:[\d.]+ black_duration:([\d.]+)/g), frozen: [...picture.matchAll(/freeze_start: ([\d.]+)[\s\S]*?(?:freeze_duration: ([\d.]+)|$)/g)].map((m) => ({ start: Number(m[1]), length: m[2] ? Number(m[2]) : end - Number(m[1]) })),
    silent: spans(sound, /silence_end: ([\d.]+) \| silence_duration: ([\d.]+)/g).map((s) => ({ start: s.start - s.length, length: s.length })), jumps, flicker, blur: blurs.length ? blurs[Math.floor(blurs.length / 2)] : null,
    dark: luma.length ? luma.filter((x) => x.v < 30).length / luma.length : 0, clippedWhite: high.length ? high.filter((x) => x > 250).length / high.length : 0,
    damaged: (picture + sound).split("\n").filter((l) => /error while decoding|corrupt|invalid data|missing reference|concealing/i.test(l)).slice(0, 5),
  };
}

/** Compares a file with what was ordered. Pure, so each rule can be tested without a video. */
export function judge(m: Measured, spec: RenderSpec, captions: TextTrack, brand: Brand): QcFinding[] {
  const out: QcFinding[] = [], add = (area: QcFinding["area"], level: QcFinding["level"], title: string, detail: string, fix = "", at?: number) => out.push({ area, level, title, detail, fix, ...(at != null && { at }) });
  const where = (t: number) => { const s = spec.scenes.findLast((x) => x.start <= t + 0.01); return s?.scene != null ? `scene ${s.scene + 1}` : "the intro or outro"; };
  // Technical
  if (m.width !== spec.width || m.height !== spec.height) add("technical", "fail", "Wrong picture size", `Ordered ${spec.width}×${spec.height}, got ${m.width}×${m.height}.`, "Render again.");
  else add("technical", "ok", "Picture size", `${m.width}×${m.height}`);
  if (Math.abs(m.fps - spec.fps) > 0.05) add("technical", "fail", "Wrong frame rate", `Ordered ${spec.fps}, got ${m.fps.toFixed(2)} frames a second.`, "Render again."); else add("technical", "ok", "Frame rate", `${spec.fps} frames a second`);
  const codec = spec.codec === "h265" ? "hevc" : "h264";
  if (m.codec !== codec) add("technical", "fail", "Wrong video format", `Ordered ${codec}, got ${m.codec}.`, "Render again."); else add("technical", "ok", "Video format", `${codec === "hevc" ? "H.265" : "H.264"}, colour ${m.colour === "bt709" ? "Rec.709" : m.colour || "not marked"}`);
  if (m.damaged.length) add("technical", "fail", "Damaged frames", m.damaged[0].slice(0, 200), "Render again. If it returns, replace the footage in that scene."); else add("technical", "ok", "Every frame decodes", `${clock(m.duration)} read from start to end`);
  if (!m.hasAudio) add("technical", "fail", "No sound track", "The file has no audio.", "Render again.");
  else if (Math.abs(m.videoSec - m.audioSec) > 0.25) add("audio", "fail", "Picture and sound differ in length", `${Math.abs(m.videoSec - m.audioSec).toFixed(2)} seconds apart.`, "Render again."); else add("audio", "ok", "In sync", "Picture and sound have the same length, and each line starts with its scene");
  const last = spec.scenes.at(-1), planned = last ? last.start + last.duration : m.duration;
  if (Math.abs(planned - m.duration) > 0.7) add("technical", "fail", "Scenes are missing or cut short", `Planned ${clock(planned)}, got ${clock(m.duration)}.`, "Render again.");
  // Sound
  if (m.hasAudio) {
    if (m.lufs == null) add("audio", spec.scenes.some((s) => s.narration > 0) ? "fail" : "warn", "The video is silent", "No sound above the noise floor was found.", "Check the narration and the music level.");
    else if (m.lufs < -19 || m.lufs > -11.5) add("audio", "warn", m.lufs < -19 ? "Quieter than other videos" : "Too loud", `${m.lufs.toFixed(1)} LUFS. YouTube plays at about -14.`, m.lufs < -19 ? "Use a better recording, or turn the music up." : "Lower the music or effects."); else add("audio", "ok", "Loudness", `${m.lufs.toFixed(1)} LUFS, close to YouTube's -14`);
    if (m.peak != null && m.peak > -0.3) add("audio", "warn", "Clipping", `Peaks reach ${m.peak.toFixed(1)} dB and can crackle.`, "Lower the music or effects, or replace a distorted recording."); else if (m.peak != null) add("audio", "ok", "No clipping", `Highest peak ${m.peak.toFixed(1)} dB`);
    for (const s of m.silent.filter((x) => x.length > 2.5 && x.start + x.length < m.duration - 1).slice(0, 5)) add("audio", "warn", `${s.length.toFixed(1)} seconds of silence`, `At ${clock(s.start)}, in ${where(s.start)}.`, "Shorten the scene, or add music or a sound.", s.start);
    for (const j of m.jumps.slice(0, 5)) add("audio", "warn", "Sudden jump in volume", `${j.by.toFixed(0)} dB louder at ${clock(j.at)}, in ${where(j.at)}.`, "Lower the effect there, or replace the recording.", j.at);
  }
  // Picture
  for (const b of m.black.filter((x) => x.start > 0.3 && x.start + x.length < m.duration - 0.8).slice(0, 5)) add("visuals", "warn", `Black for ${b.length.toFixed(1)} seconds`, `At ${clock(b.start)}, in ${where(b.start)}.`, "Check the footage there, or use a plain cut.", b.start);
  for (const f of m.frozen.filter((x) => x.length >= 4).slice(0, 5)) add("visuals", "warn", `Nothing moves for ${Math.round(f.length)} seconds`, `From ${clock(f.start)}, in ${where(f.start)}.`, "Add a camera move, footage over it, or a graphic.", f.start);
  for (const f of m.flicker.slice(0, 5)) add("visuals", "warn", "Flicker", `Brightness jumps from frame to frame at ${clock(f.at)}, in ${where(f.at)}.`, "Replace the clip, or make another take.", f.at);
  if (m.blur != null && m.blur > 12) add("visuals", "warn", "Soft picture", `Edges are ${m.blur.toFixed(1)} pixels wide on average.`, "Use sharper footage where it matters."); else add("visuals", "ok", "Sharpness", "Edges are crisp in the frames sampled");
  if (m.dark > 0.4) add("visuals", "warn", "Mostly very dark", `${Math.round(m.dark * 100)}% of frames.`, "Many people watch on a phone in daylight. Lower the strength of the look."); else if (m.clippedWhite > 0.4) add("visuals", "warn", "Blown-out whites", `${Math.round(m.clippedWhite * 100)}% of the frames sampled.`, "Choose better exposed footage."); else add("visuals", "ok", "Exposure", "Within range");
  for (const s of spec.scenes.filter((x) => x.upscale > 1.25)) add("visuals", s.upscale > 1.9 ? "warn" : "look", `Low-resolution source in scene ${(s.scene ?? 0) + 1}`, `Enlarged ${s.upscale.toFixed(1)} times. Enlarging adds no detail.`, `Use a larger picture or clip${Math.min(spec.width, spec.height) > 1080 ? ", or export at 1080p" : ""}.`, s.start);
  for (const s of spec.scenes.filter((x) => x.loops)) add("visuals", "warn", `The clip repeats in scene ${(s.scene ?? 0) + 1}`, "It is shorter than the narration, so it starts over.", "Use a longer clip, or lay other footage over the end.", s.start);
  const same = spec.scenes.filter((s) => s.scene != null), cards = same.filter((s) => !["image", "video"].includes(s.visual)).length;
  if (same.length >= 3 && cards === same.length) add("visuals", "warn", "Only text cards", "Without footage or pictures a video looks like a slideshow.", "Add footage to several scenes.");
  const ai = spec.scenes.filter((s) => s.aiVideo);
  if (ai.length) add("visuals", "look", "Watch the AI clips closely", `${ai.map((s) => `Scene ${(s.scene ?? 0) + 1} at ${clock(s.start)}`).join(", ")}. Software can't judge faces, hands or impossible motion reliably.`, "Replace any clip with a distorted face or hand, or that looks different from its neighbours.", ai[0].start);
  // Words
  for (const s of spec.scenes) { const chars = s.text.join(" ").length, need = chars / 16 + 0.8; if (need > s.duration) add("content", "warn", `Too much text in ${s.scene != null ? `scene ${s.scene + 1}` : s.heading}`, `Reading it takes about ${need.toFixed(1)} seconds. It is on screen for ${s.duration.toFixed(1)}.`, "Shorten it, or keep the scene longer.", s.start); }
  const r = contrast(brand.text, brand.background);
  if (r < 4.5) add("visuals", "warn", "Graphics are hard to read", `Text and background contrast is ${r.toFixed(1)} to 1. Aim for 4.5.`, "Change the brand colours under Settings."); else add("visuals", "ok", "Readable graphics", `Contrast ${r.toFixed(1)} to 1`);
  const fast = captions.find((c) => c.text.length / Math.max(0.2, c.end - c.start) > 25);
  if (fast) add("content", "warn", "Captions pass quickly", `"${fast.text.slice(0, 60)}" at ${clock(fast.start)}.`, "Slow the voice a little, or simplify the sentence.", fast.start);
  if (!captions.length && spec.scenes.some((s) => s.narration > 0)) add("content", "warn", "No captions", "Many people watch without sound.", "Render again.");
  add("content", "look", "Watch it once from start to end", "Accuracy, usefulness and pacing need a person.", "");
  return out;
}
export const verdict = (f: QcFinding[]): QcReport["verdict"] => (f.some((x) => x.level === "fail") ? "fail" : f.some((x) => x.level === "warn") ? "review" : "pass");

export async function inspectRender(file: string, spec: RenderSpec, captions: TextTrack, brand: Brand): Promise<QcReport> {
  const m = await measure(file), findings = judge(m, spec, captions, brand);
  return { at: new Date().toISOString(), verdict: verdict(findings), findings, measured: { "Picture size": `${m.width}×${m.height}`, "Frames a second": m.fps, Format: m.codec, Length: clock(m.duration), "Loudness, LUFS": m.lufs, "Highest peak, dB": m.peak } };
}
/** Runs the inspection again on a finished video. */
export async function recheck({ job, progress }: JobContext) {
  const id = String(job.payload.renderId), [r] = await db.select().from(schema.renders).where(and(eq(schema.renders.id, id), eq(schema.renders.itemId, job.itemId!)));
  await getItem(job.channelId!, job.itemId!);
  if (!r?.storageKey || !r.spec) throw new UserError("This version was made before quality reports existed. Render it again.");
  const dir = await mkdtemp(path.join(os.tmpdir(), "yta-qc-"));
  try {
    await progress("Checking picture, sound and file");
    const file = path.join(dir, "video.mp4");
    await downloadTo(r.storageKey, file);
    const qc = await inspectRender(file, r.spec, r.captions ?? [], (await getChannel(job.channelId!)).brand);
    await db.update(schema.renders).set({ qc }).where(eq(schema.renders.id, id));
    return { pass: "No problems found", review: "Some points need a look", fail: "Problems found" }[qc.verdict];
  } finally { await rm(dir, { recursive: true, force: true }); }
}
