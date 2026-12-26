import { getCredential, type CredentialName } from "@/lib/credentials";
import { NotConfiguredError, PermanentError } from "@/lib/errors";
import { HttpError, http, httpJson } from "@/lib/http";

export type VideoRequest = { model: string; prompt: string; seconds: number; portrait: boolean; /** First frame, JPEG or PNG. */ image?: { mime: string; base64: string } | null; /** Our own id, sent where the provider can look a job up by it. */ key: string };
export type VideoState = { state: "running"; note?: string } | { state: "failed"; error: string; charged: boolean; usd?: number } | { state: "done"; url: string; usd?: number };
export type VideoModel = { id: string; name: string; seconds: number[]; output: string; text: boolean; image: boolean };
export type VideoProvider = {
  id: string; name: string; credential: CredentialName | null; simulated?: boolean; local?: boolean; models: VideoModel[]; maxPrompt: number; rights: string; pricing: string;
  submit?: (key: string, r: VideoRequest) => Promise<string>;
  poll?: (key: string, jobId: string) => Promise<VideoState>;
  /** Finds a job whose submission got no answer. Only where the provider's API offers it. */
  recover?: (key: string, ours: string) => Promise<string | null>;
  headers?: (key: string, url: URL) => Record<string, string>;
};
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
/** Nothing is sent twice: every request that can cost money goes out once, with no automatic retry. */
const post = <T>(service: string, url: string, headers: Record<string, string>, body: unknown) =>
  httpJson<T>(url, { service, method: "POST", retries: 0, timeoutMs: 120_000, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

/** Contract taken from Runway's official SDK, @runwayml/sdk 4.32. */
const RUNWAY = "https://api.dev.runwayml.com/v1", runwayHead = (k: string) => ({ authorization: `Bearer ${k}`, "x-runway-version": "2024-11-06" });
const runway: VideoProvider = {
  id: "runway", name: "Runway", credential: "RUNWAYML_API_SECRET", maxPrompt: 1000, rights: "Runway's help centre says you own what you generate and may use it commercially", pricing: "https://docs.dev.runwayml.com/guides/pricing/",
  models: [{ id: "gen4.5", name: "Gen-4.5", seconds: range(2, 10), output: "1280×720", text: true, image: true }, { id: "gen4_turbo", name: "Gen-4 Turbo", seconds: range(2, 10), output: "1280×720", text: false, image: true }],
  async submit(k, r) {
    const body = { model: r.model, promptText: r.prompt, duration: r.seconds, ratio: r.portrait ? "720:1280" : "1280:720", ...(r.image && { promptImage: `data:${r.image.mime};base64,${r.image.base64}` }) };
    return (await post<{ id: string }>("Runway", `${RUNWAY}/${r.image ? "image_to_video" : "text_to_video"}`, runwayHead(k), body)).id;
  },
  async poll(k, id) {
    type T = { status: string; progress?: number; output?: string[]; failure?: string; cost?: { credits: number } };
    const t = await httpJson<T>(`${RUNWAY}/tasks/${encodeURIComponent(id)}`, { service: "Runway", headers: runwayHead(k) }), usd = t.cost ? t.cost.credits / 100 : undefined;
    if (t.status === "SUCCEEDED") return t.output?.[0] ? { state: "done", url: t.output[0], usd } : { state: "failed", error: "Runway finished without a file", charged: true, usd };
    if (t.status === "FAILED" || t.status === "CANCELLED") return { state: "failed", error: t.failure ?? "Runway cancelled the task", charged: usd !== 0, usd };
    return { state: "running", note: t.progress ? `${Math.round(t.progress * 100)}%` : undefined };
  },
};
/** Contract: aistudio.google.com/docs/veo. */
const GEMINI = "https://generativelanguage.googleapis.com/v1beta";
const veo: VideoProvider = {
  id: "veo", name: "Google Veo", credential: "GEMINI_API_KEY", maxPrompt: 3000, rights: "Google's API terms say it claims no ownership of generated content. Every clip carries an invisible SynthID mark", pricing: "https://ai.google.dev/gemini-api/docs/pricing",
  models: [["veo-3.1-fast-generate-preview", "Veo 3.1 Fast"], ["veo-3.1-generate-preview", "Veo 3.1"], ["veo-3.1-lite-generate-preview", "Veo 3.1 Lite"]].map(([id, name]) => ({ id, name, seconds: [8], output: "1920×1080, 24 fps", text: true, image: true })),
  async submit(k, r) {
    const instance = { prompt: r.prompt, ...(r.image && { image: { inlineData: { mimeType: r.image.mime, data: r.image.base64 } } }) };
    // 1080p is offered at 8 seconds only.
    const op = await post<{ name: string }>("Google Veo", `${GEMINI}/models/${r.model}:predictLongRunning`, { "x-goog-api-key": k }, { instances: [instance], parameters: { aspectRatio: r.portrait ? "9:16" : "16:9", resolution: "1080p", durationSeconds: "8" } });
    return op.name;
  },
  async poll(k, id) {
    if (!/^[\w./-]+$/.test(id) || id.includes("..")) throw new PermanentError("Google returned an unexpected job name");
    type Op = { done?: boolean; error?: { message: string }; response?: { generateVideoResponse?: { generatedSamples?: { video?: { uri?: string } }[]; raiMediaFilteredReasons?: string[] } } };
    const op = await httpJson<Op>(`${GEMINI}/${id}`, { service: "Google Veo", headers: { "x-goog-api-key": k } });
    if (!op.done) return { state: "running" };
    const url = op.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri;
    return url ? { state: "done", url } : { state: "failed", error: op.error?.message ?? op.response?.generateVideoResponse?.raiMediaFilteredReasons?.[0] ?? "Google returned no video", charged: false };
  },
  headers: (k, url): Record<string, string> => (url.hostname === "generativelanguage.googleapis.com" ? { "x-goog-api-key": k } : {}),
};
/** Contract: kling.ai/document-api, Kling 3.0 Turbo. */
const KLING = "https://api-singapore.klingai.com", bearer = (k: string) => ({ authorization: `Bearer ${k}` });
type KlingReply<T> = { code: number; message: string; data: T };
type KlingTask = { id: string; status: string; message?: string; outputs?: { type: string; url?: string }[] };
const klingOk = <T>(r: KlingReply<T>) => { if (r.code !== 0) throw new HttpError(400, r.message || `code ${r.code}`, "Kling"); return r.data; };
const kling: VideoProvider = {
  id: "kling", name: "Kling", credential: "KLING_API_KEY", maxPrompt: 2500, rights: "Not confirmed. Read Kling's API terms on commercial use and branding before you publish", pricing: "https://kling.ai/document-api/pricing/base/video",
  models: [{ id: "kling-3.0-turbo", name: "Kling 3.0 Turbo", seconds: range(3, 15), output: "1920×1080", text: true, image: true }],
  async submit(k, r) {
    const options = { external_task_id: r.key, watermark_info: { enabled: false } }, settings = { resolution: "1080p", duration: r.seconds };
    const body = r.image ? { contents: [{ type: "prompt", text: r.prompt }, { type: "first_frame", url: r.image.base64 }], settings, options } : { prompt: r.prompt, settings: { ...settings, aspect_ratio: r.portrait ? "9:16" : "16:9" }, options };
    return klingOk(await post<KlingReply<{ id: string }>>("Kling", `${KLING}/${r.image ? "image" : "text"}-to-video/${r.model}`, bearer(k), body)).id;
  },
  async poll(k, id) {
    const t = klingOk(await httpJson<KlingReply<KlingTask[]>>(`${KLING}/tasks?${new URLSearchParams({ task_ids: id })}`, { service: "Kling", headers: bearer(k) }))[0];
    if (!t) return { state: "failed", error: "Kling no longer knows this task", charged: true };
    if (t.status === "failed") return { state: "failed", error: t.message || "Kling couldn't make this clip", charged: false };
    const url = t.outputs?.find((o) => o.type === "video")?.url;
    return t.status === "succeeded" && url ? { state: "done", url } : { state: "running" };
  },
  recover: async (k, ours) => klingOk(await httpJson<KlingReply<KlingTask[]>>(`${KLING}/tasks?${new URLSearchParams({ external_task_ids: ours })}`, { service: "Kling", headers: bearer(k) }))[0]?.id ?? null,
};
/** Drawn on this machine with FFmpeg, see services/studio/local-clip. */
const local: VideoProvider = { id: "local", name: "Local animation", credential: null, local: true, maxPrompt: 2500, rights: "Made on your own machine", pricing: "", models: [{ id: "backdrop", name: "Abstract moving backdrop", seconds: range(3, 20), output: "1920×1080", text: true, image: false }] };
const simulated: VideoProvider = { id: "simulated", name: "Practice generator", credential: null, local: true, simulated: true, maxPrompt: 2500, rights: "Can't be published", pricing: "", models: [{ id: "placeholder", name: "Labelled placeholder", seconds: range(3, 15), output: "1920×1080", text: true, image: false }] };

export const VIDEO_PROVIDERS = [local, runway, veo, kling, simulated];
export function videoProvider(id: string) {
  const p = VIDEO_PROVIDERS.find((x) => x.id === id);
  if (!p) throw new PermanentError("That video generator isn't supported.");
  return p;
}
export async function keyFor(p: VideoProvider) {
  const k = p.credential ? await getCredential(p.credential) : "";
  if (k == null) throw new NotConfiguredError(`Add a ${p.name} API key under Settings first.`);
  return k;
}
/** The closest length the model offers that covers the scene, or its longest. */
export const clipSeconds = (m: VideoModel, want: number) => m.seconds.find((s) => s >= want - 0.05) ?? m.seconds.at(-1)!;

const MAX = 500 * 1024 * 1024;
export async function downloadClip(p: VideoProvider, key: string, address: string) {
  // Redirects are followed by hand, so a key is only ever sent to the provider's own API host.
  let url = new URL(address);
  for (let hop = 0; hop < 5; hop++) {
    if (url.protocol !== "https:" || !url.hostname.includes(".") || /^(\d+\.){3}\d+$|\.local$|\.internal$/.test(url.hostname)) throw new PermanentError(`${p.name} returned an unsafe download address.`);
    const res = await http(url.href, { service: `${p.name} download`, timeoutMs: 300_000, redirect: "manual", okStatuses: [301, 302, 303, 307, 308], headers: p.headers?.(key, url) ?? {} });
    if (res.status >= 300) { const to = res.headers.get("location"); if (!to) break; url = new URL(to, url); continue; }
    const chunks: Uint8Array[] = [];
    let n = 0;
    for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) { if ((n += c.length) > MAX) throw new PermanentError("That clip is larger than 500 MB."); chunks.push(c); }
    return Buffer.concat(chunks);
  }
  throw new PermanentError(`${p.name} didn't return the clip.`);
}
