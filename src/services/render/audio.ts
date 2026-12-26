import { stat } from "node:fs/promises";
import path from "node:path";
import type { Plan } from "@/lib/cinema";
import { ffmpeg, run } from "@/lib/proc";

export const SR = 48000;
/** Integrated loudness and true peak, measured the way broadcasters and YouTube do. */
export async function loudness(file: string): Promise<{ lufs: number | null; peak: number | null }> {
  const j = await run("sh", ["-c", 'exec ffmpeg -hide_banner -nostdin -nostats -i "$1" -vn -af ebur128=peak=true:framelog=quiet -f null - 2>&1', "sh", file], { timeoutMs: 10 * 60_000 }).catch(() => "");
  const tail = j.slice(j.lastIndexOf("Summary:")), num = (re: RegExp) => { const v = Number(tail.match(re)?.[1] ?? NaN); return Number.isFinite(v) ? v : null; }, lufs = num(/I:\s+(-?[\d.]+) LUFS/);
  return { lufs: lufs != null && lufs > -69 ? lufs : null, peak: num(/Peak:\s+(-?[\d.]+) dBFS/) };
}
const gainTo = (target: number, now: number | null, most = 24) => (now == null ? 0 : Math.max(-most, Math.min(most, target - now)));

/** Cleans one recording and brings it to the same loudness as the others, so scenes don't jump. */
export async function prepareVoice(src: string, out: string, plan: Plan) {
  const af = [plan.denoise && "afftdn=nr=12:nf=-45:tn=1", "highpass=f=75", plan.voiceEq && "equalizer=f=220:t=q:w=1:g=-2,equalizer=f=3400:t=q:w=1.2:g=2", plan.voiceEq && "deesser=i=0.25", plan.voiceCompress && "acompressor=threshold=-21dB:ratio=3:attack=8:release=160:makeup=1.4"].filter(Boolean).join(",");
  const mid = `${out}.pre.wav`;
  await ffmpeg(["-i", src, "-vn", "-af", `${af},aresample=${SR}`, "-ac", "1", mid]);
  const { lufs } = await loudness(mid);
  await ffmpeg(["-i", mid, "-af", `volume=${gainTo(-17, lufs).toFixed(2)}dB,alimiter=limit=0.9:level=disabled,afade=t=in:d=0.01,areverse,afade=t=in:d=0.02,areverse`, "-ac", "2", out]);
}
type Cue = { file: string; at: number };
export async function mixTrack(o: { dir: string; duration: number; voices: Cue[]; effects: Cue[]; music: string | null; plan: Plan }) {
  const { duration, plan } = o, inputs: string[] = [], chains: string[] = [], mix: string[] = [], d = duration.toFixed(3);
  const add = (args: string[]) => { inputs.push(...args); return inputs.filter((x) => x === "-i").length - 1; }, stereo = `aresample=${SR},aformat=sample_fmts=fltp:channel_layouts=stereo`;
  const bed = add(["-f", "lavfi", "-t", d, "-i", `anullsrc=r=${SR}:cl=stereo`]);
  const place = (cues: Cue[], tag: string, gain: number) => cues.map((c, i) => { const k = add(["-i", c.file]); chains.push(`[${k}:a]${stereo},volume=${gain.toFixed(3)},adelay=${Math.round(c.at * 1000)}:all=1[${tag}${i}]`); return `[${tag}${i}]`; });
  const v = place(o.voices, "v", 1), x = place(o.effects, "x", (plan.sfxLevel / 100) * 0.8);
  chains.push(`[${bed}:a]${stereo}${v.length ? "[b]" : "[voice]"}`);
  if (v.length) chains.push(`[b]${v.join("")}amix=inputs=${v.length + 1}:duration=first:normalize=0[voice]`);
  if (o.music && plan.musicLevel > 0) {
    const { lufs } = await loudness(o.music), k = add(["-stream_loop", "-1", "-i", o.music]), out = Math.min(3, duration / 4);
    chains.push(`[${k}:a]${stereo},atrim=0:${d},volume=${(gainTo(-16, lufs) + 20 * Math.log10((plan.musicLevel / 100) ** 1.3)).toFixed(2)}dB,afade=t=in:d=${Math.min(1.5, out).toFixed(2)},afade=t=out:st=${(duration - out).toFixed(3)}:d=${out.toFixed(2)}[m]`);
    if (plan.ducking > 0) { chains.push("[voice]asplit=2[voice2][key]", `[m][key]sidechaincompress=threshold=0.02:ratio=${(1 + (plan.ducking / 100) * 11).toFixed(1)}:attack=25:release=450[ducked]`); mix.push("[voice2]", "[ducked]"); } else mix.push("[voice]", "[m]");
  } else mix.push("[voice]");
  mix.push(...x);
  const raw = path.join(o.dir, "mix.wav"), out = path.join(o.dir, "master.wav");
  chains.push(`${mix.join("")}amix=inputs=${mix.length}:duration=first:normalize=0[out]`);
  await ffmpeg([...inputs, "-filter_complex", chains.join(";"), "-map", "[out]", "-t", d, "-c:a", "pcm_f32le", raw]);
  // Measured first, then set with one fixed gain. That keeps quiet and loud passages as they were mixed.
  const { lufs } = await loudness(raw);
  await ffmpeg(["-i", raw, "-af", `volume=${gainTo(-14, lufs).toFixed(2)}dB,alimiter=limit=0.79:attack=4:release=60:level=disabled`, "-c:a", "pcm_s24le", out]);
  return out;
}

export type Effect = "whoosh" | "pop" | "riser" | "impact" | "tick";
/** Simple generated sounds. They belong to the user, so no licence is needed. */
export function effectFor(text: string): Effect | null {
  if (/whoosh|swoosh|swipe/i.test(text)) return "whoosh";
  if (/riser|build|swell/i.test(text)) return "riser";
  if (/impact|boom|thud|hit/i.test(text)) return "impact";
  if (/tick|clock|keyboard|typing/i.test(text)) return "tick";
  return /pop|click|ding|chime/i.test(text) ? "pop" : null;
}
export async function synthSfx(dir: string, kind: Effect) {
  const file = path.join(dir, `${kind}.wav`);
  if (await stat(file).catch(() => null)) return file;
  const [src, af] = {
    whoosh: [`anoisesrc=d=0.6:c=pink:r=${SR}:a=0.6`, "bandpass=f=900:w=700,afade=t=in:d=0.25:curve=qsin,afade=t=out:st=0.25:d=0.35"],
    pop: [`sine=f=880:d=0.18:r=${SR}`, "afade=t=out:st=0.02:d=0.16,volume=0.8"],
    riser: [`aevalsrc='0.25*sin(2*PI*(120*t+110*t*t))+0.12*random(0)*t/2':d=2:s=${SR}`, "lowpass=f=3500,afade=t=in:d=1.8:curve=exp,afade=t=out:st=1.85:d=0.15"],
    impact: [`aevalsrc='0.9*sin(2*PI*(58*t-9*t*t))*exp(-3.2*t)+0.2*(random(0)-0.5)*exp(-28*t)':d=1.4:s=${SR}`, "lowpass=f=900"],
    tick: [`aevalsrc='0.5*sin(2*PI*2300*mod(t,0.25))*exp(-90*mod(t,0.25))':d=1:s=${SR}`, "highpass=f=500"],
  }[kind];
  await ffmpeg(["-f", "lavfi", "-i", src, "-af", af, file]);
  return file;
}
/** Original music beds, written as formulas on this machine. Nobody else's recording or tune is used. */
export async function synthMusic(dir: string, kind: "ambient" | "warm" | "pulse" | "tension") {
  const file = path.join(dir, `music-${kind}.wav`), bar = kind === "tension" ? 6 : 4;
  const chords = { ambient: [[110, 164.81, 220, 261.63, 392], [87.31, 174.61, 220, 261.63, 329.63], [130.81, 196, 261.63, 329.63, 392], [98, 146.83, 196, 246.94, 293.66]], warm: [[130.81, 196, 246.94, 329.63], [110, 164.81, 261.63, 329.63], [87.31, 174.61, 220, 349.23], [98, 146.83, 246.94, 392]], pulse: [[110, 220, 261.63, 329.63], [87.31, 174.61, 261.63, 349.23], [130.81, 196, 261.63, 392], [98, 196, 246.94, 293.66]], tension: [[73.42, 110, 146.83, 174.61], [69.3, 103.83, 138.59, 174.61], [73.42, 116.54, 146.83, 196], [65.41, 98, 130.81, 155.56]] }[kind];
  const env = kind === "warm" ? "(exp(-1.1*mod(t,2))*(1-exp(-60*mod(t,2))))" : kind === "pulse" ? `(0.35+0.65*exp(-7*mod(t,0.5)))*sin(PI*mod(t,${bar})/${bar})` : `sin(PI*mod(t,${bar})/${bar})`;
  const voices = chords.map((c, i) => `(${c.map((f, k) => `${(0.13 - k * 0.018).toFixed(3)}*sin(2*PI*${f}*t)*(1+0.15*sin(2*PI*${0.2 + k * 0.07}*t))`).join("+")})*between(mod(t,${bar * 4}),${i * bar},${(i + 1) * bar})*${env}`).join("+");
  await ffmpeg(["-f", "lavfi", "-i", `aevalsrc='${voices}':d=${bar * 8}:s=${SR}`, "-af", `lowpass=f=${kind === "tension" ? 700 : kind === "warm" ? 2200 : 1400},aecho=0.8:0.6:180|320:0.25|0.18`, "-ac", "2", file]);
  return file;
}
