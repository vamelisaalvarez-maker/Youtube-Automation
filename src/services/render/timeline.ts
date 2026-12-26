import type { TextTrack, Scene } from "@/lib/types";

export const ASPECTS = { "16:9": [1920, 1080], "9:16": [1080, 1920], "1:1": [1080, 1080], "4:5": [1080, 1350] } as const;
export type Aspect = keyof typeof ASPECTS;
export const TRANSITION_SECONDS = 0.5;
/** Silence around each scene's narration, so words never fall inside a transition. */
export const LEAD = 0.35, TAIL = 0.45;

export type Clip = { duration: number; transition: Scene["transition"] };
export type Placed = Clip & { start: number; overlap: number };
/** clip.transition is how the clip enters. The overlap shortens the film, so later clips start earlier. */
export function buildTimeline(clips: Clip[]): { clips: Placed[]; duration: number } {
  let end = 0;
  const placed = clips.map((c, i) => {
    const overlap = i === 0 || c.transition === "cut" ? 0 : Math.min(TRANSITION_SECONDS * (c.transition === "dissolve" ? 2 : 1), c.duration / 3, clips[i - 1].duration / 3);
    const start = Math.max(0, end - overlap);
    end = start + c.duration;
    return { ...c, start, overlap };
  });
  return { clips: placed, duration: end };
}

type Word = { text: string; start: number; end: number };
/** Spreads the words over the measured speech time, by length, with extra time after punctuation. */
export function spreadWords(text: string, duration: number): Word[] {
  const tokens = text.match(/\S+/g) ?? [];
  const weight = (t: string) => t.length + 1 + (/[.!?]["')\]]*$/.test(t) ? 6 : /[,;:]$/.test(t) ? 3 : 0);
  const total = tokens.reduce((n, t) => n + weight(t), 0);
  let at = 0;
  return tokens.map((t) => { const start = at; at += (weight(t) / total) * duration; return { text: t, start, end: at }; });
}
/** Uses measured word times, with the script's own spelling when pronunciations changed the spoken text. */
export function alignWords(text: string, duration: number, measured?: Word[]): Word[] {
  const tokens = text.match(/\S+/g) ?? [];
  if (!measured?.length) return spreadWords(text, duration);
  if (measured.length === tokens.length) return tokens.map((t, i) => ({ ...measured[i], text: t }));
  return spreadWords(text, measured.at(-1)!.end);
}
export function toCaptions(words: Word[], offset: number, maxChars: number): TextTrack {
  const out: TextTrack = [];
  let cur: Word[] = [];
  const flush = () => { if (cur.length) out.push({ start: offset + cur[0].start, end: offset + cur.at(-1)!.end, text: cur.map((w) => w.text).join(" ") }); cur = []; };
  for (const w of words) {
    if (cur.length && (cur.map((x) => x.text).join(" ").length + w.text.length + 1 > maxChars || w.end - cur[0].start > 5)) flush();
    cur.push(w);
    if (/[.!?]["')\]]*$/.test(w.text)) flush();
  }
  flush();
  return out;
}
const stamp = (sec: number, sep: string, digits: number) => {
  const unit = 10 ** digits, t = Math.max(0, Math.round(sec * unit)), s = Math.floor(t / unit);
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return { h: Math.floor(s / 3600), rest: `${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}${sep}${p(t % unit, digits)}` };
};
export const toSrt = (track: TextTrack) =>
  track.map((c, i) => { const f = (x: number) => { const s = stamp(x, ",", 3); return `${String(s.h).padStart(2, "0")}:${s.rest}`; }; return `${i + 1}\n${f(c.start)} --> ${f(c.end)}\n${c.text}\n`; }).join("\n");

export function toAss(track: TextTrack, [w, h]: readonly [number, number]) {
  const portrait = h > w, size = Math.round(Math.min(w, h) * (portrait ? 0.066 : 0.056));
  const f = (x: number) => { const s = stamp(x, ".", 2); return `${s.h}:${s.rest}`; };
  // Braces and backslashes are ASS control characters.
  const safe = (t: string) => t.replace(/\\/g, "/").replace(/\{/g, "(").replace(/\}/g, ")").replace(/\n/g, " ");
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${w}
PlayResY: ${h}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Main,Archivo,${size},&H00FFFFFF,&H00FFFFFF,&H00000000,&H96000000,1,0,0,0,100,100,0,0,1,${Math.max(2, Math.round(size / 14))},0,2,${Math.round(w * 0.08)},${Math.round(w * 0.08)},${Math.round(h * (portrait ? 0.2 : 0.06))},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${track.map((c) => `Dialogue: 0,${f(c.start)},${f(c.end)},Main,,0,0,0,,${safe(c.text)}`).join("\n")}
`;
}
/** YouTube needs a chapter at 0:00, at least three chapters, and 10 seconds or more for each. */
export function toChapters(scenes: { heading: string; start: number }[], duration: number) {
  const out: { at: number; title: string }[] = [];
  for (const s of scenes) {
    const at = out.length ? Math.floor(s.start) : 0;
    if (out.length && at - out.at(-1)!.at < 10) continue;
    if (s.heading.trim() && s.heading !== out.at(-1)?.title) out.push({ at, title: s.heading.trim().slice(0, 80) });
  }
  if (out.length > 1 && duration - out.at(-1)!.at < 10) out.pop();
  return out.length >= 3 ? out : [];
}
