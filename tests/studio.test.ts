import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, schema } from "@/db";
import { planSchema, shotSchema } from "@/lib/cinema";
import { DEFAULT_BRAND, type RenderSpec, type Scene } from "@/lib/types";
import { VIDEO_PROVIDERS, videoProvider } from "@/providers/video";
import { attachToScene, deleteAsset, getAsset, storeFile } from "@/services/assets";
import { checkPackage, evaluate } from "@/services/compliance";
import { loadPackage } from "@/services/package";
import { countUp, parseBar } from "@/services/render/cards";
import { cameraMove } from "@/services/render/camera";
import { cueTime, produce } from "@/services/render";
import { speechFor } from "@/services/render/speech";
import { latestScript, saveScript } from "@/services/scripts";
import { clearUnknown, refusal, spending } from "@/services/studio/budget";
import { relevance, stockQuery } from "@/services/studio/broll";
import { buildPrompt, directStoryboard, suggestShots } from "@/services/studio/direction";
import { POLL, checkClip, generateClip, requestClip } from "@/services/studio/generate";
import { compareChoices } from "@/services/studio/learn";
import { inspectRender, judge, measure, verdict, type Measured } from "@/services/studio/qc";
import { approveStoryboard, patchScene, savePlan, storyboardApproval } from "@/services/studio/scenes";
import { createShort, findSegments } from "@/services/studio/shorts";
import { analyseStory, applyHook } from "@/services/studio/story";
import { ctx, goodScript, makeChannel, makeItem, makeUser, mockFetch } from "./helpers";

const scene = (p: Partial<Scene> = {}): Scene => ({ heading: "Write a price", section: "Main", narration: "Write one price on paper.", onScreenText: [], visual: "title", footage: "Hands writing a price tag on a wooden desk", visualPrompt: "", sfx: "", editing: "", transition: "fade", ...p });
const plan = planSchema.parse({});
const mp4 = (args: string[] = []) => { const f = path.join(mkdtempSync(path.join(os.tmpdir(), "yta-s-")), "v.mp4"); execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc2=s=320x180:r=24:d=1", ...args, "-pix_fmt", "yuv420p", f]); return readFileSync(f); };

describe("direction", () => {
  it("varies shot size and camera between neighbours", () => {
    const shots = suggestShots(Array.from({ length: 9 }, (_, i) => scene({ heading: `Part ${i}` })), plan);
    for (let i = 1; i < shots.length; i++) { expect(shots[i].angle).not.toBe(shots[i - 1].angle); expect(shots[i].movement === shots[i - 1].movement && shots[i].movement !== "static").toBe(false); }
  });
  it("writes a prompt within each provider's limit, with references word for word", () => {
    const ref = { id: "00000000-0000-4000-8000-000000000001", name: "The desk", description: "scratched oak desk with a brass lamp" }, shot = shotSchema.parse({ description: "A hand writes a price", negative: "logos", environment: "x ".repeat(190), referenceIds: [ref.id] });
    for (const p of VIDEO_PROVIDERS) { const t = buildPrompt(shot, p, [ref]); expect(t.length).toBeLessThanOrEqual(p.maxPrompt); expect(t).toContain(ref.description); expect(t.includes("logos")).toBe(p.id !== "runway"); }
  });
  it("eases camera moves inside the picture and cuts long stills", () => {
    expect(cameraMove("push_in", 100, { x: 0.5, y: 0.5 }, { fps: 30, punch: false }).cuts).toBe(1);
    expect(cameraMove("push_in", 600, { x: 0.5, y: 0.5 }, { fps: 30, punch: true }).cuts).toBe(3);
  });
});
describe("graphics", () => {
  it("reads chart lines and refuses unclear ones", () => {
    expect(parseBar("Rent: $1,200")).toEqual({ label: "Rent", value: 1200, shown: "$1,200" });
    expect(parseBar("Battery: 45%")?.value).toBe(45); expect(parseBar("Just words")).toBeNull();
  });
  it("counts up to the exact figure and leaves years alone", () => { expect(countUp("$1,250")?.at(-1)).toBe("$1,250"); expect(countUp("7.5 hours")?.at(-1)).toBe("7.5 hours"); expect(countUp("2027")).toBeNull(); expect(countUp("3 steps")).toBeNull(); });
  it("finds when a phrase is spoken", () => {
    const w = "Start with rent and then food costs".split(" ").map((text, i) => ({ text, start: i }));
    expect(cueTime("Food costs", w)).toBe(5); expect(cueTime("Insurance", w)).toBeNull();
  });
});
describe("matching and structure", () => {
  it("scores footage by what should be visible", () => {
    const s = scene(); expect(relevance(s, "Hand writing on a price tag", "image").score).toBeGreaterThan(relevance(s, "Desk", "image").score); expect(relevance(s, "Mountain lake", "video").score).toBe(0); expect(stockQuery(s)).toContain("hands");
  });
  it("flags greetings, repetition and long holds", () => {
    const c = goodScript(["Hey everyone, welcome back to the channel.", "Write one price on paper and show it to a friend today.", "Write one price on paper and show it to a friend today."]), t = analyseStory(c, plan, false).map((x) => x.title).join(" | ");
    expect(t).toContain("Starts with a greeting"); expect(t).toContain("repeats a sentence");
  });
  it("finds Shorts that don't overlap and warns about ones that lean on context", () => {
    const long = "This is one plain sentence with about ten words in it. ".repeat(6), c = goodScript([`Why do most people undercharge? ${long}`, `And as I said earlier it adds up. ${long}`, `You can fix it with 3 numbers. ${long}`]), s = findSegments(c);
    expect(s.length).toBeGreaterThan(1); expect(new Set(s.flatMap((x) => Array.from({ length: x.to - x.from + 1 }, (_, i) => x.from + i))).size).toBe(s.reduce((n, x) => n + x.to - x.from + 1, 0));
    expect(s.find((x) => x.from === 1)?.cautions.length).toBeGreaterThan(0);
  });
  it("compares choices only with enough real videos", () => {
    const v = (held: number) => ({ hookType: "question", preset: "educational", perf: { views: 100, durationSec: 300, avgViewedPct: 40, retention: [{ at: 0.1, ratio: held }] } as never });
    expect(compareChoices([v(0.6), v(0.7)], 3)).toEqual([]); expect(compareChoices([v(0.6), v(0.7), v(0.8)], 3).find((x) => x.what === "Opening")).toMatchObject({ n: 3, held: 70 });
  });
});

const spec: RenderSpec = { width: 1920, height: 1080, fps: 30, codec: "h264", grade: "natural", captions: true, music: "none", notes: [], scenes: [{ scene: 0, heading: "A", start: 0, duration: 10, visual: "image", aiVideo: false, upscale: 1, loops: false, text: ["A"], narration: 8 }] };
const good: Measured = { width: 1920, height: 1080, fps: 30, codec: "h264", colour: "bt709", duration: 10, videoSec: 10, audioSec: 10, hasAudio: true, lufs: -14, peak: -1.5, black: [], frozen: [], silent: [], jumps: [], flicker: [], blur: 4, dark: 0, clippedWhite: 0, damaged: [] }, track = [{ start: 0, end: 3, text: "Write one price" }];
describe("quality control", () => {
  it("passes a sound file but always leaves the last word to a person", () => { const f = judge(good, spec, track, DEFAULT_BRAND); expect(verdict(f)).toBe("pass"); expect(f.some((x) => x.level === "look")).toBe(true); });
  it.each<[string, Partial<Measured>, Partial<RenderSpec["scenes"][number]>, "fail" | "review", string]>([
    ["size", { width: 1280, height: 720 }, {}, "fail", "Wrong picture size"], ["frame rate", { fps: 24 }, {}, "fail", "Wrong frame rate"], ["damage", { damaged: ["error while decoding MB 1 1"] }, {}, "fail", "Damaged frames"], ["no sound", { hasAudio: false, lufs: null, peak: null }, {}, "fail", "No sound track"], ["sync", { audioSec: 9 }, {}, "fail", "Picture and sound differ in length"],
    ["cut short", { duration: 6, videoSec: 6, audioSec: 6 }, {}, "fail", "Scenes are missing or cut short"], ["clipping", { peak: 0.4 }, {}, "review", "Clipping"], ["frozen", { frozen: [{ start: 2, length: 6 }] }, {}, "review", "Nothing moves for 6 seconds"], ["upscaled", {}, { upscale: 2.4 }, "review", "Low-resolution source in scene 1"], ["too much text", {}, { text: ["x".repeat(300)] }, "review", "Too much text in scene 1"],
  ])("reports %s", (_n, m, s, v, title) => { const f = judge({ ...good, ...m }, { ...spec, scenes: [{ ...spec.scenes[0], ...s }] }, track, DEFAULT_BRAND); expect(verdict(f)).toBe(v); expect(f.map((x) => x.title)).toContain(title); });
  it("measures black, silence and flicker in a real file", async () => {
    const f = path.join(mkdtempSync(path.join(os.tmpdir(), "yta-q-")), "v.mp4");
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc2=s=320x180:r=30:d=2", "-f", "lavfi", "-i", "color=black:s=320x180:r=30:d=2", "-f", "lavfi", "-i", "color=gray:s=320x180:r=30:d=2,geq=lum='if(mod(N,2),90,150)':cb=128:cr=128", "-f", "lavfi", "-i", "sine=f=300:d=2,apad=whole_dur=6", "-filter_complex", "[0][1][2]concat=n=3[v]", "-map", "[v]", "-map", "3:a", "-c:v", "libx264", "-crf", "16", "-t", "6", "-pix_fmt", "yuv420p", f]);
    const m = await measure(f);
    expect(m.black[0]?.start).toBeCloseTo(2, 0); expect(m.silent[0]?.length).toBeGreaterThan(3); expect(m.flicker.length).toBeGreaterThan(0); expect(m.flicker[0].at).toBeGreaterThan(3.9);
  });
});

describe("spending", () => {
  const b = { monthlyUsd: 10, perVideoUsd: 5, dailyClips: 2, dailyImages: 2, beforeApprovalUsd: 0, ownerOverUsd: 2, prefer: "free" as const }, s = { monthUsd: 0, itemUsd: 0, clipsToday: 0, imagesToday: 0 }, ask = { kind: "video" as const, usd: 1, storyboardApproved: true, role: "editor", capUsd: null };
  it("applies every limit", () => {
    expect(refusal(ask, s, b)).toBeNull(); expect(refusal({ ...ask, storyboardApproved: false }, s, b)).toMatch(/storyboard/); expect(refusal(ask, { ...s, clipsToday: 2 }, b)).toMatch(/limit/); expect(refusal(ask, { ...s, monthUsd: 9.5 }, b)).toMatch(/month/);
    expect(refusal(ask, { ...s, itemUsd: 4.5 }, b)).toMatch(/video/); expect(refusal({ ...ask, capUsd: 0.5 }, s, b)).toMatch(/0\.50/); expect(refusal({ ...ask, usd: 3 }, s, b)).toMatch(/owner/); expect(refusal({ ...ask, usd: 3, role: "owner" }, s, b)).toBeNull();
  });
});
async function setup() {
  const c = await makeChannel(), item = await makeItem(c.id), user = await makeUser();
  await saveScript(c.id, item.id, goodScript(), "Channel tone", "Rin");
  await directStoryboard(ctx(c.id, {}, item.id));
  return { c, item, user };
}
describe("paid clips", () => {
  beforeEach(() => { vi.unstubAllGlobals(); vi.stubEnv("RUNWAYML_API_SECRET", "test-key"); POLL.everyMs = 1; POLL.forMs = 5000; });
  const ask = { scene: 0, provider: "runway", model: "gen4.5", seconds: 5, useImage: false, realistic: true, newTake: false, agreedUsd: 0.6 };
  const genOf = async (jobId: string) => { const [j] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, jobId)); return String(j.payload.generationId); };
  it("waits for storyboard approval, sends once, attaches the clip and never repeats a paid request", async () => {
    const { c, item, user } = await setup(), file = mp4();
    await expect(requestClip(c.id, item.id, ask, user)).rejects.toThrow(/storyboard/);
    await approveStoryboard(c.id, item.id, user);
    await expect(requestClip(c.id, item.id, { ...ask, agreedUsd: 0.1 }, user)).rejects.toThrow(/now costs/);
    const id = await genOf(await requestClip(c.id, item.id, ask, user));
    let polls = 0;
    const calls = mockFetch((u, i) => i.method === "POST" ? { json: { id: "t1" } } : u.pathname.endsWith("/tasks/t1") ? { json: ++polls < 2 ? { status: "RUNNING" } : { status: "SUCCEEDED", output: ["https://cdn.example.com/a.mp4"], cost: { credits: 60 } } } : undefined);
    const inner = globalThis.fetch; vi.stubGlobal("fetch", async (u: string, i?: RequestInit) => { if (!String(u).includes("cdn.example.com")) return inner(u, i); expect(JSON.stringify(i?.headers ?? {})).not.toContain("test-key"); return new Response(new Uint8Array(file)); });
    await generateClip(ctx(c.id, { generationId: id }, item.id));
    const [g] = await db.select().from(schema.generations).where(eq(schema.generations.id, id)); expect(g).toMatchObject({ status: "succeeded", actualUsd: 0.6 });
    expect((await latestScript(item.id))!.content.scenes[0].assetId).toBe(g.assetId); expect(await getAsset(c.id, g.assetId!)).toMatchObject({ aiGenerated: true, realisticAi: true, width: 320 });
    expect(await storyboardApproval(item.id, (await latestScript(item.id))!.content)).not.toBeNull();
    await generateClip(ctx(c.id, { generationId: id }, item.id)); await expect(requestClip(c.id, item.id, ask, user)).rejects.toThrow(/already have/);
    expect(calls.filter((x) => x.init.method === "POST")).toHaveLength(1); expect((await spending(item.id)).itemUsd).toBeCloseTo(0.6);
  });
  it("treats a refusal as free and a lost answer as possibly charged", async () => {
    const { c, item, user } = await setup(); await approveStoryboard(c.id, item.id, user);
    let id = await genOf(await requestClip(c.id, item.id, ask, user)); mockFetch(() => ({ status: 400, json: { error: "bad prompt" } }));
    await expect(generateClip(ctx(c.id, { generationId: id }, item.id))).rejects.toThrow(/Nothing was charged/); expect((await spending(item.id)).itemUsd).toBe(0);
    await db.delete(schema.jobs); id = await genOf(await requestClip(c.id, item.id, ask, user)); const calls = mockFetch(() => ({ status: 502, body: "x" }));
    await expect(generateClip(ctx(c.id, { generationId: id }, item.id))).rejects.toThrow(/may have been charged/); await expect(generateClip(ctx(c.id, { generationId: id }, item.id))).rejects.toThrow(/may or may not/);
    expect(calls).toHaveLength(1); expect((await spending(item.id)).itemUsd).toBeCloseTo(0.6); await expect(requestClip(c.id, item.id, ask, user)).rejects.toThrow(/no clear answer/);
    await clearUnknown(c.id, id, false); expect((await spending(item.id)).itemUsd).toBe(0);
  });
  it("only asks again about a clip that is still being made", async () => {
    const { c, item, user } = await setup(); await approveStoryboard(c.id, item.id, user); const id = await genOf(await requestClip(c.id, item.id, ask, user));
    POLL.forMs = 5; const calls = mockFetch((_u, i) => (i.method === "POST" ? { json: { id: "t2" } } : { json: { status: "PENDING" } }));
    await expect(generateClip(ctx(c.id, { generationId: id }, item.id))).rejects.toThrow(/Check again/); await db.delete(schema.jobs); await checkClip(c.id, id);
    await expect(generateClip(ctx(c.id, { generationId: id }, item.id))).rejects.toThrow(/Check again/); expect(calls.filter((x) => x.init.method === "POST")).toHaveLength(1);
  });
  it("makes a labelled practice clip that can never be published", async () => {
    const { c, item, user } = await setup(), id = await genOf(await requestClip(c.id, item.id, { ...ask, provider: "simulated", model: "placeholder", seconds: 3, agreedUsd: 0 }, user));
    await generateClip(ctx(c.id, { generationId: id }, item.id)); const s = (await latestScript(item.id))!.content.scenes[0], a = await getAsset(c.id, s.assetId!); expect(a).toMatchObject({ simulated: true, kind: "video" });
    await db.insert(schema.renders).values({ itemId: item.id, scriptId: (await latestScript(item.id))!.id, aspect: "16:9", quality: "final", status: "ready", usedAssetIds: [a.id], simulated: true });
    const { findings } = await evaluate(c.id, item.id); expect(findings.find((f) => f.title === "A practice clip is in the video")?.level).toBe("block");
  });
});
describe("provider contracts", () => {
  beforeEach(() => vi.unstubAllGlobals());
  const r = { prompt: "A hand writes", seconds: 5, portrait: true, key: "ours" };
  it("Runway, Veo and Kling send what their documentation describes", async () => {
    const calls = mockFetch((u) => u.hostname.includes("runway") ? { json: { id: "1" } } : u.hostname.includes("google") ? { json: { name: "models/veo/operations/2" } } : { json: { code: 0, message: "ok", data: { id: "3" } } }), body = (i: number) => JSON.parse(String(calls[i].init.body));
    expect(await videoProvider("runway").submit!("k", { ...r, model: "gen4.5" })).toBe("1"); expect(calls[0].url.pathname).toBe("/v1/text_to_video"); expect(body(0)).toEqual({ model: "gen4.5", promptText: r.prompt, duration: 5, ratio: "720:1280" });
    expect(await videoProvider("veo").submit!("k", { ...r, model: "veo-3.1-fast-generate-preview" })).toBe("models/veo/operations/2"); expect(body(1).parameters).toMatchObject({ aspectRatio: "9:16", resolution: "1080p" });
    expect(await videoProvider("kling").submit!("k", { ...r, model: "kling-3.0-turbo", image: { mime: "image/jpeg", base64: "abc" } })).toBe("3"); expect(calls[2].url.pathname).toBe("/image-to-video/kling-3.0-turbo"); expect(body(2).options.external_task_id).toBe("ours");
  });
  it("refuses unsafe job names", async () => { mockFetch(() => undefined); await expect(videoProvider("veo").poll!("k", "../../secrets")).rejects.toThrow(/unexpected/); });
});
describe("storyboard and script", () => {
  it("keeps the approval when a file changes and drops it when the shot changes", async () => {
    const { c, item, user } = await setup(), now = async () => storyboardApproval(item.id, (await latestScript(item.id))!.content); await approveStoryboard(c.id, item.id, user);
    await patchScene(c.id, item.id, 0, (s) => { s.graphics = [{ kind: "keyword", text: "Price", sub: "", at: null }]; }); expect(await now()).not.toBeNull();
    await patchScene(c.id, item.id, 0, (s) => { s.shot!.angle = "macro"; }); expect(await now()).toBeNull();
    await expect(patchScene(c.id, item.id, 0, (s) => { s.narration = "New words"; })).rejects.toThrow();
  });
  it("places an opening as a new version", async () => {
    const { c, item } = await setup(); await savePlan(c.id, item.id, { hooks: [{ type: "question", text: "What did your last hour earn?", why: "", simulated: false }] });
    expect(await applyHook(c.id, item.id, 0, "Rin")).toBe(2); expect((await latestScript(item.id))!.content.scenes[0].narration).toMatch(/^What did your last hour earn\?/);
  });
  it("starts a Short with its own checks, not flagged as a copy of its source", async () => {
    const { c, item } = await setup(); await savePlan(c.id, item.id, { shorts: [{ from: 0, to: 1, seconds: 20, score: 60, title: "Undercharging", why: "", cautions: [] }] });
    const s = await createShort(c.id, item.id, 0, "Rin"); expect(s).toMatchObject({ format: "short", sourceItemId: item.id, status: "script_draft" }); expect((await latestScript(s.id))!.content.needsFactCheck).toBe(true);
    expect((await evaluate(c.id, s.id)).findings.map((f) => f.title)).not.toContain("Too similar to another of your videos");
  });
  it("won't delete a file that lies over a scene", async () => {
    const { c, item } = await setup(), [a] = await db.insert(schema.assets).values({ channelId: c.id, kind: "image", name: "Desk", storageKey: "x", mime: "image/png", bytes: 1, source: "Upload", license: "I made it" }).returning();
    await patchScene(c.id, item.id, 1, (s) => { s.layers = [{ assetId: a.id, at: 1, duration: 2, mode: "full" }]; }); await expect(deleteAsset(c.id, a.id, "Rin")).rejects.toThrow(/used in/); await attachToScene(c.id, item.id, 0, "assetId", a.id);
  });
  it("blocks publishing when the quality check failed, and asks about its warnings", async () => {
    const { c, item } = await setup(), p = await loadPackage(c.id, item.id), qc = (v: "fail" | "review") => ({ at: "", verdict: v, measured: {}, findings: [{ area: "audio" as const, level: v === "fail" ? "fail" as const : "warn" as const, title: "T", detail: "", fix: "" }] }), level = (v: "fail" | "review") => checkPackage({ ...p, render: { spec, qc: qc(v), captions: [] } as never }, { others: [], settings: { similarityWarnPct: 40, policyMaxAgeDays: 30 } as never, policyAgeDays: 1, publicUrl: true }).find((f) => f.rule === "quality_check")?.level;
    expect(level("fail")).toBe("block"); expect(level("review")).toBe("warn");
  });
});
describe("narration", () => {
  it("pays once for the same words, however often the video is rendered", async () => {
    vi.unstubAllGlobals(); vi.stubEnv("ELEVENLABS_API_KEY", "k"); const { c, item } = await setup(), wav = path.join(mkdtempSync(path.join(os.tmpdir(), "yta-v-")), "a.mp3"); execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=d=1", wav]);
    const calls = mockFetch(() => ({ json: { audio_base64: readFileSync(wav).toString("base64"), alignment: null } })), input = { text: "Write one price.", brand: { ...DEFAULT_BRAND, voiceProvider: "elevenlabs" as const, voiceId: "v1" }, style: "calm" as const, dir: path.dirname(wav), channelId: c.id, itemId: item.id };
    const a = await speechFor({ ...input, name: "one" }), b = await speechFor({ ...input, name: "two" }); expect(calls).toHaveLength(1); expect(b.duration).toBeCloseTo(a.duration, 1);
    await speechFor({ ...input, name: "three", style: "energetic" }); expect(calls).toHaveLength(2);
  });
});
describe("a cinematic render", () => {
  it.each(["h264", "h265"] as const)("puts footage, layers, graphics and every new card into one valid %s file", async (codec) => {
    const c = await makeChannel(), dir = mkdtempSync(path.join(os.tmpdir(), "yta-r-")), src = path.join(dir, "src.mp4"), pic = path.join(dir, "p.png");
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=25:d=3", "-pix_fmt", "yuv420p", src]); execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "mandelbrot=s=1280x720", "-frames:v", "1", pic]);
    const add = async (f: string, name: string) => (await storeFile(f, { channelId: c.id, name, source: "Test", license: "CC0" })).id, clip = await add(src, "clip.mp4"), photo = await add(pic, "photo.png"), shot = shotSchema.parse({ movement: "push_in" });
    const size: [number, number] = codec === "h265" ? [360, 640] : [640, 360], p = planSchema.parse({ codec, fps: 24, grade: "warm", music: "none", animate: true, grain: true });
    const r = await produce({ dir, size, brand: DEFAULT_BRAND, channelId: c.id, channelName: "T", title: "T", progress: async () => {}, plan: p, o: { aspect: codec === "h265" ? "9:16" : "16:9", quality: "final", burnCaptions: true, music: "none", introOutro: false }, scenes: [
      scene({ assetId: photo, shot, narration: "Write one price on paper.", graphics: [{ kind: "lower_third", text: "One price", sub: "On paper", at: null }], layers: [{ assetId: clip, at: 0.5, duration: 1, mode: "inset" }] }),
      scene({ visual: "chart", onScreenText: ["Rent: $900", "Food: $420"], narration: "Rent is nine hundred.", transition: "dissolve" }), scene({ visual: "timeline", onScreenText: ["2025: Start", "2026: Grow"], narration: "Two dates.", transition: "push" }), scene({ visual: "process", onScreenText: ["Write", "Divide"], narration: "Two steps.", transition: "dip" }),
      scene({ assetId: clip, trim: 0.5, focus: { x: 0.2, y: 0.5 }, narration: "Then a clip.", transition: "cut" }),
    ] });
    const m = await measure(r.file); expect(m).toMatchObject({ width: size[0], height: size[1], fps: 24, codec: codec === "h265" ? "hevc" : "h264", colour: "bt709", hasAudio: true, damaged: [] }); expect(Math.abs(m.videoSec - m.audioSec)).toBeLessThan(0.15); expect(m.lufs).toBeCloseTo(-14, 0);
    const q = await inspectRender(r.file, r.spec, r.captions, DEFAULT_BRAND); expect(q.findings.filter((f) => f.level === "fail")).toEqual([]); expect(r.spec.scenes.map((x) => x.scene)).toEqual([0, 1, 2, 3, 4]);
  }, 120_000);
});
