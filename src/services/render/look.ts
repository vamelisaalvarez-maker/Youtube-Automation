import type { Grade, Shot } from "@/lib/cinema";
import { run } from "@/lib/proc";

/**
 * A look, scaled by strength. Colour is pushed only into shadows and highlights. Mid-tones, where skin sits, keep their hue,
 * and "vibrance" lifts dull colours while leaving saturated ones and skin mostly alone.
 */
type Look = { shadow: [number, number, number]; high: [number, number, number]; contrast: number; vibrance: number; saturation: number; lift: number; roll: number; vignette: number };
const LOOKS: Record<Grade, Look> = {
  natural: { shadow: [0, 0, 0.01], high: [0.015, 0.005, -0.01], contrast: 0.1, vibrance: 0.1, saturation: 1, lift: 0.01, roll: 0.02, vignette: 0 },
  warm: { shadow: [0.015, 0, -0.015], high: [0.035, 0.012, -0.035], contrast: 0.1, vibrance: 0.14, saturation: 1, lift: 0.025, roll: 0.03, vignette: 0.25 },
  cool: { shadow: [-0.03, 0, 0.06], high: [-0.01, 0, 0.02], contrast: 0.14, vibrance: 0.02, saturation: 0.94, lift: 0.01, roll: 0.02, vignette: 0.2 },
  documentary: { shadow: [0, 0.005, 0], high: [0.01, 0.005, -0.01], contrast: 0.12, vibrance: -0.08, saturation: 0.86, lift: 0.015, roll: 0.03, vignette: 0 },
  luxury: { shadow: [0.01, 0, 0.005], high: [0.04, 0.02, -0.02], contrast: 0.24, vibrance: 0.02, saturation: 0.93, lift: 0, roll: 0.02, vignette: 0.45 },
  dramatic: { shadow: [-0.05, 0.01, 0.06], high: [0.06, 0.015, -0.05], contrast: 0.28, vibrance: 0.06, saturation: 0.95, lift: 0, roll: 0.02, vignette: 0.4 },
};
const n = (x: number) => x.toFixed(4);
export function gradeFilter(grade: Grade, strength: number, gamma = 1, grain = false) {
  const l = LOOKS[grade], k = Math.max(0, Math.min(1, strength / 100)), c = l.contrast * k * 0.5, out: string[] = [];
  if (Math.abs(gamma - 1) > 0.01) out.push(`eq=gamma=${n(gamma)}`);
  if (k > 0) {
    out.push(`curves=master='0/${n(l.lift * k)} 0.25/${n(0.25 - c * 0.3)} 0.5/0.5 0.75/${n(0.75 + c * 0.3)} 1/${n(1 - l.roll * k)}'`);
    out.push(`colorbalance=${["rs", "gs", "bs"].map((x, i) => `${x}=${n(l.shadow[i] * k * 1.6)}`).join(":")}:${["rh", "gh", "bh"].map((x, i) => `${x}=${n(l.high[i] * k * 1.6)}`).join(":")}`);
    if (l.saturation !== 1) out.push(`eq=saturation=${n(1 + (l.saturation - 1) * k)}`);
    if (l.vibrance) out.push(`vibrance=intensity=${n(l.vibrance * k)}`);
    if (l.vignette * k > 0.02) out.push(`vignette=angle=${n(l.vignette * k * 0.9)}`);
  }
  if (grain) out.push("noise=alls=5:allf=t");
  return out.join(",");
}
/** Everything leaves here as SDR Rec.709. HDR footage is tone-mapped first; without that it would look grey. */
export const toSdr = (transfer?: string) => (transfer === "smpte2084" || transfer === "arib-std-b67" ? "zscale=t=linear:npl=100,format=gbrpf32le,tonemap=hable:desat=0,zscale=p=bt709:t=bt709:m=bt709:r=tv,format=yuv420p," : "");
export const TAG709 = "setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv";

/** Nudges a shot toward the others' brightness, by at most 12%. Shots that are dark on purpose are left alone. */
export async function exposureGamma(file: string, shot: Shot | null | undefined, grade: Grade, still: boolean) {
  if ((shot && ["low_key", "blue_hour", "practical", "backlit"].includes(shot.lighting)) || grade === "luxury" || grade === "dramatic") return 1;
  const out = await run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-i", file, "-vf", `${still ? "" : "fps=1,"}scale=160:-2,format=yuv420p,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-`, "-frames:v", "6", "-f", "null", "-"], { timeoutMs: 60_000 }).catch(() => "");
  const y = [...out.matchAll(/YAVG=([\d.]+)/g)].map((m) => Number(m[1]));
  if (!y.length) return 1;
  const mean = Math.min(0.95, Math.max(0.03, (y.reduce((a, b) => a + b, 0) / y.length - 16) / 219));
  return Math.min(1.12, Math.max(0.9, 1 + (Math.log(mean) / Math.log(0.44) - 1) * 0.25));
}
