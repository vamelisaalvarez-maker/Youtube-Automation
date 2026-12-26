import { createReadStream } from "node:fs";
import path from "node:path";
import { VOICES, type VoiceStyle } from "@/lib/cinema";
import { sha256 } from "@/lib/crypto";
import { probe } from "@/lib/proc";
import { getSettings } from "@/lib/settings";
import { downloadTo, storage } from "@/lib/storage";
import type { Brand } from "@/lib/types";
import { applyPronunciations, voiceFor, type Speech } from "@/providers/voice";
import { paidCall } from "../studio/budget";

export type SpeechInput = { text: string; brand: Brand; style: VoiceStyle; dir: string; name: string; channelId: string; itemId?: string };
export const speechText = (text: string, brand: Brand) => applyPronunciations(text, brand.pronunciations);
export const speechKey = (text: string, brand: Brand, style: VoiceStyle, model: string) => [speechText(text, brand), brand.voiceId, brand.voiceSpeed, style, model];
/** Each paid line is recorded once and kept, so rendering again, or a render that failed halfway, never pays for the same words twice. */
export async function speechFor({ text, brand, style, dir, name, channelId, itemId }: SpeechInput): Promise<Speech> {
  const v = VOICES[style][1], voice = await voiceFor(brand), say = speechText(text, brand), input = { text: say, voiceId: brand.voiceId, speed: brand.voiceSpeed * v.speed, dir, name, tone: { stability: v.stability, style: v.style } };
  if (brand.voiceProvider === "local") return voice.speak(input);
  const { voiceModel, prices } = await getSettings(), key = speechKey(text, brand, style, voiceModel);
  let fresh: Speech | null = null;
  const row = await paidCall({ kind: "voice", channelId, itemId: itemId ?? null, provider: "elevenlabs", model: voiceModel, usd: (say.length / 1000) * prices.voicePer1k, storyboardApproved: true, role: "editor", capUsd: null, request: { text: say.slice(0, 200), characters: say.length }, key },
    () => voice.speak(input),
    async (g, s) => { fresh = s; const storageKey = `voice/${channelId}/${sha256(g.id)}${path.extname(s.file)}`; await storage().put(storageKey, createReadStream(s.file), "audio/mpeg"); return { storageKey, meta: { words: s.words ?? null } }; });
  if (fresh) return fresh;
  const file = path.join(dir, `${name}${path.extname(row.storageKey!)}`);
  await downloadTo(row.storageKey!, file);
  return { file, duration: (await probe(file)).duration, words: (row.meta?.words as Speech["words"]) ?? undefined };
}
