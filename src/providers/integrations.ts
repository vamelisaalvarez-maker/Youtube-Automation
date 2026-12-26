import { inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { getCredential, type CredentialName } from "@/lib/credentials";
import { env } from "@/lib/env";
import { errorText } from "@/lib/errors";
import { http, httpJson } from "@/lib/http";
import { run } from "@/lib/proc";
import { testAnthropic } from "./llm";
import { getConnection, resolveChannel } from "./youtube";
import { listElevenVoices } from "./voice";

export type Status = "connected" | "not_connected" | "auth_required" | "incomplete" | "error" | "untested" | "unsupported";
export type Integration = {
  id: string; name: string; purpose: string; cost: string; without: string; link?: string;
  keys: CredentialName[]; test?: () => Promise<void>;
};

const need = async (n: CredentialName) => (await getCredential(n)) ?? Promise.reject(new Error("No key saved"));

export const INTEGRATIONS: Integration[] = [
  { id: "anthropic", name: "Anthropic Claude", purpose: "Research, ideas, scripts, fact-checks, SEO and reports", cost: "Paid, per use", without: "Generation returns placeholders marked Simulated", link: "https://platform.claude.com", keys: ["ANTHROPIC_API_KEY"], test: async () => testAnthropic(await need("ANTHROPIC_API_KEY")) },
  { id: "youtube-data", name: "YouTube Data API", purpose: "Public research: demand, competitors, audience questions", cost: "Free, with daily limits", without: "Niche evidence and competitor sync are unavailable", link: "https://console.cloud.google.com/apis/library/youtube.googleapis.com", keys: ["YOUTUBE_API_KEY"], test: async () => { await need("YOUTUBE_API_KEY"); await resolveChannel("@YouTubeCreators"); } },
  { id: "google-oauth", name: "Google sign-in for YouTube", purpose: "Lets you connect a channel for uploads and analytics", cost: "Free", without: "Export a publishing package and upload it yourself", link: "https://console.cloud.google.com/apis/credentials", keys: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"] },
  { id: "elevenlabs", name: "ElevenLabs", purpose: "Natural voiceovers with exact caption timing", cost: "Free tier; commercial use needs a paid plan", without: "A robotic local voice, or your own recording per scene", link: "https://elevenlabs.io", keys: ["ELEVENLABS_API_KEY"], test: async () => { await listElevenVoices(await need("ELEVENLABS_API_KEY")); } },
  { id: "openai-images", name: "OpenAI Images", purpose: "AI illustrations for scenes and thumbnails", cost: "Paid, per image", without: "Built-in graphics, uploads and stock photos", link: "https://platform.openai.com", keys: ["OPENAI_API_KEY"], test: async () => { await http("https://api.openai.com/v1/models", { service: "OpenAI", headers: { authorization: `Bearer ${await need("OPENAI_API_KEY")}` } }); } },
  { id: "runway", name: "Runway", purpose: "AI video clips from a prompt or a scene's picture, up to 10 seconds at 720p", cost: "Paid, about $0.05 to $0.12 a second. You buy credits in advance", without: "Stock footage, your own clips, graphics or the free moving backdrop", link: "https://dev.runwayml.com", keys: ["RUNWAYML_API_SECRET"], test: async () => { await http("https://api.dev.runwayml.com/v1/organization", { service: "Runway", headers: { authorization: `Bearer ${await need("RUNWAYML_API_SECRET")}`, "x-runway-version": "2024-11-06" } }); } },
  { id: "veo", name: "Google Veo", purpose: "AI video clips of 8 seconds at 1080p", cost: "Paid, about $0.08 to $0.40 a second. Needs billing on the Google project", without: "Same as Runway", link: "https://aistudio.google.com/apikey", keys: ["GEMINI_API_KEY"], test: async () => { await http("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { service: "Google Veo", headers: { "x-goog-api-key": await need("GEMINI_API_KEY") } }); } },
  { id: "kling", name: "Kling", purpose: "AI video clips of 3 to 15 seconds at 1080p", cost: "Paid, about $0.14 a second", without: "Same as Runway", link: "https://kling.ai/document-api", keys: ["KLING_API_KEY"], test: async () => { await http("https://api-singapore.klingai.com/tasks?external_task_ids=connection-test", { service: "Kling", okStatuses: [400, 404], headers: { authorization: `Bearer ${await need("KLING_API_KEY")}` } }); } },
  { id: "pexels", name: "Pexels", purpose: "Licensed stock photos and video", cost: "Free", without: "Openverse photos, or your own footage", link: "https://www.pexels.com/api/", keys: ["PEXELS_API_KEY"], test: async () => { await http("https://api.pexels.com/v1/curated?per_page=1", { service: "Pexels", headers: { authorization: await need("PEXELS_API_KEY") } }); } },
  { id: "openverse", name: "Openverse", purpose: "Openly licensed photos, with attribution recorded", cost: "Free, no key", without: "", link: "https://openverse.org", keys: [], test: async () => { await httpJson("https://api.openverse.org/v1/images/?q=desk&page_size=1", { service: "Openverse", retries: 0 }); } },
  { id: "ffmpeg", name: "FFmpeg (on the worker)", purpose: "Renders video, captions and the local voice", cost: "Free", without: "No video can be rendered", keys: [], test: async () => { const f = await run("ffmpeg", ["-hide_banner", "-filters"]); if (!/\bflite\b/.test(f)) throw new Error("This ffmpeg build has no flite voice. Rendering works, but only with ElevenLabs or uploaded narration."); } },
  { id: "webhook", name: "Webhook", purpose: "Sends new leads, publishing events and reports to an email tool, Zapier or Make", cost: "Free here", without: "Notifications stay inside this app", keys: ["WEBHOOK_URL"], test: async () => { await http(await need("WEBHOOK_URL"), { service: "Webhook", method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ event: "test" }) }); } },
];

/** Named in the product brief but with no adapter here. Shown as unavailable, with what to do instead. */
export const UNSUPPORTED = [
  { name: "Other AI video generators (Sora, Luma, Pika...)", instead: "Generate the clip in that tool, then upload it to a scene in Video production." },
  { name: "AI upscaling", instead: "Quality control names every scene with low-resolution footage. Replace it, or upscale it elsewhere and upload the result." },
  { name: "Maps", instead: "Make the map in a tool whose licence allows video use, then upload it as a scene picture." },
  { name: "Canva", instead: "Design there, export PNG or MP4, and upload it as a scene visual or thumbnail background." },
  { name: "Affiliate networks", instead: "Clicks are counted by this app's own short links. Enter conversions and commissions in Monetization." },
  { name: "Email marketing services", instead: "Use the webhook with your provider, Zapier or Make." },
];

export async function integrationStatuses() {
  const rows = await db.select().from(schema.credentials);
  const byName = new Map(rows.map((r) => [r.provider, r]));
  return Promise.all(INTEGRATIONS.map(async (i) => {
    const present = await Promise.all(i.keys.map(getCredential));
    const t = byName.get(`test:${i.id}`);
    let status: Status;
    if (i.keys.length && present.every((k) => !k)) status = "not_connected";
    else if (present.some((k) => !k)) status = "incomplete";
    else if (!i.test) status = "connected";
    else if (!t?.lastTestAt) status = "untested";
    else status = t.lastTestOk ? "connected" : "error";
    return { ...i, test: undefined, testable: !!i.test, status, lastTestAt: t?.lastTestAt ?? null, lastError: t?.lastError ?? null, fromEnv: i.keys.filter((k) => !!process.env[k]) };
  }));
}
export async function testIntegration(id: string) {
  const i = INTEGRATIONS.find((x) => x.id === id);
  if (!i?.test) throw new Error("This integration has no test");
  let error: string | null = null;
  try { await i.test(); } catch (e) { error = errorText(e); }
  const row = { provider: `test:${id}`, lastTestAt: new Date(), lastTestOk: !error, lastError: error };
  await db.insert(schema.credentials).values(row).onConflictDoUpdate({ target: schema.credentials.provider, set: row });
  return error;
}
export const clearTests = (ids: string[]) => db.delete(schema.credentials).where(inArray(schema.credentials.provider, ids.map((i) => `test:${i}`)));

export async function youtubeStatus(channelId: string): Promise<{ status: Status; detail: string }> {
  const [c, id, secret] = await Promise.all([getConnection(channelId), getCredential("GOOGLE_CLIENT_ID"), getCredential("GOOGLE_CLIENT_SECRET")]);
  if (c) return { status: c.status === "auth_required" ? "auth_required" : c.status === "error" ? "error" : "connected", detail: c.lastError ?? c.title };
  if (!id || !secret) return { status: "incomplete", detail: "Google OAuth client ID and secret are missing" };
  return { status: "not_connected", detail: `Redirect address: ${env().APP_URL}/api/youtube/callback` };
}
