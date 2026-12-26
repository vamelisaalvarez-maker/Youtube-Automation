import { writeFile } from "node:fs/promises";
import path from "node:path";
import { getCredential } from "@/lib/credentials";
import { NotConfiguredError } from "@/lib/errors";
import { httpJson } from "@/lib/http";
import { ffmpeg, probe } from "@/lib/proc";
import { getSettings } from "@/lib/settings";
import type { Brand } from "@/lib/types";

/** Word timings are present only when the provider measured them. */
export type Speech = { file: string; duration: number; words?: { text: string; start: number; end: number }[] };
type Input = { text: string; voiceId: string; speed: number; dir: string; name: string; /** Delivery, for voices that can act. */ tone?: { stability: number; style: number } };
export interface VoiceProvider { speak(i: Input): Promise<Speech> }

export const LOCAL_VOICES = [
  { id: "slt", name: "Local female (robotic, for drafts)" }, { id: "rms", name: "Local male (robotic, for drafts)" },
  { id: "awb", name: "Local Scottish male (robotic, for drafts)" }, { id: "kal16", name: "Local basic male (robotic, for drafts)" },
];

export function applyPronunciations(text: string, map: Record<string, string>) {
  for (const [word, say] of Object.entries(map)) {
    if (!word) continue;
    const w = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${w}(?![\\p{L}\\p{N}])`, "giu"), () => say);
  }
  return text;
}

/** Runs entirely on this machine through ffmpeg's flite voice. Free, English only, clearly synthetic. */
const local: VoiceProvider = {
  async speak({ text, voiceId, speed, dir, name }) {
    const voice = LOCAL_VOICES.some((v) => v.id === voiceId) ? voiceId : "slt";
    const txt = `${name}.txt`, file = path.join(dir, `${name}.wav`);
    await writeFile(path.join(dir, txt), text.normalize("NFKD").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, ", ").replace(/[^\x20-\x7e\n]/g, ""));
    // The relative file name keeps user text and paths out of the filter string.
    await ffmpeg(["-f", "lavfi", "-i", `flite=textfile=${txt}:voice=${voice}`, "-af", `atempo=${speed},aresample=48000`, "-ac", "1", file], dir);
    return { file, duration: (await probe(file)).duration };
  },
};

type Alignment = { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] };
export function wordsFromAlignment(a: Alignment) {
  const out: NonNullable<Speech["words"]> = [];
  let cur: (typeof out)[number] | null = null;
  a.characters.forEach((ch, i) => {
    if (/\s/.test(ch)) { cur = null; return; }
    if (!cur) out.push((cur = { text: "", start: a.character_start_times_seconds[i], end: 0 }));
    cur.text += ch;
    cur.end = a.character_end_times_seconds[i];
  });
  return out;
}
const elevenlabs = (key: string, model: string): VoiceProvider => ({
  async speak({ text, voiceId, speed, dir, name, tone }) {
    const r = await httpJson<{ audio_base64: string; alignment: Alignment | null }>(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}/with-timestamps?output_format=mp3_44100_128`, {
        service: "ElevenLabs", method: "POST", timeoutMs: 180_000,
        headers: { "xi-api-key": key, "content-type": "application/json" },
        body: JSON.stringify({ text, model_id: model, voice_settings: { speed: Math.min(1.2, Math.max(0.7, speed)), ...tone } }),
      });
    const file = path.join(dir, `${name}.mp3`);
    await writeFile(file, Buffer.from(r.audio_base64, "base64"));
    return { file, duration: (await probe(file)).duration, words: r.alignment ? wordsFromAlignment(r.alignment) : undefined };
  },
});

export async function voiceFor(brand: Brand): Promise<VoiceProvider> {
  if (brand.voiceProvider === "local") return local;
  const key = await getCredential("ELEVENLABS_API_KEY");
  if (!key) throw new NotConfiguredError("This channel uses an ElevenLabs voice, but no ElevenLabs key is saved. Add one under Settings or switch to the local draft voice.");
  return elevenlabs(key, (await getSettings()).voiceModel);
}
export const listElevenVoices = (key: string) =>
  httpJson<{ voices: { voice_id: string; name: string; category?: string }[] }>("https://api.elevenlabs.io/v1/voices", { service: "ElevenLabs", headers: { "xi-api-key": key } });
