import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { ffmpeg } from "@/lib/proc";
import type { Brand } from "@/lib/types";
import { canvas, fit, textBlock } from "../render/cards";
import { TAG709 } from "../render/look";

/** A moving colour backdrop, or a placeholder that says on every frame that it is one. Drawn on this machine at no cost. */
export async function drawClip(o: { seconds: number; portrait: boolean; brand: Brand; seed: number; label?: string }) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "yta-clip-")), [w, h] = o.portrait ? [1080, 1920] : [1920, 1080], hex = (c: string) => c.replace("#", "0x"), file = path.join(dir, "clip.mp4");
  try {
    const inputs = ["-f", "lavfi", "-i", `gradients=s=${w / 4}x${h / 4}:r=30:d=${o.seconds}:n=3:c0=${hex(o.brand.background)}:c1=${hex(o.brand.secondary)}:c2=${hex(o.brand.background)}:speed=0.012:seed=${o.seed % 100000}:type=radial`];
    let chain = `[0:v]scale=${w}:${h}:flags=bicubic,gblur=sigma=24,eq=brightness=-0.06:saturation=0.8,noise=alls=3:allf=t`;
    if (o.label) {
      const m = Math.min(w, h), a = { size: m * 0.09, lines: ["SIMULATED"] }, b = fit(o.label, { w: w * 0.8, h: h * 0.3, max: m * 0.04, min: m * 0.022 }), png = path.join(dir, "label.png");
      await sharp(Buffer.from(canvas(w, h, `<rect width="${w}" height="${h}" fill="#000" opacity=".45"/>${textBlock(a, w / 2, h * 0.3, "#fff", { weight: 800, anchor: "middle" })}${textBlock(b, w / 2, h * 0.3 + m * 0.16, "#fff", { weight: 600, anchor: "middle" })}`))).png().toFile(png);
      inputs.push("-i", png); chain += "[bg];[bg][1:v]overlay";
    }
    await ffmpeg([...inputs, "-filter_complex", `${chain},scale=out_color_matrix=bt709:out_range=tv,${TAG709},format=yuv420p[v]`, "-map", "[v]", "-t", String(o.seconds), "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-movflags", "+faststart", file]);
    return await readFile(file);
  } finally { await rm(dir, { recursive: true, force: true }); }
}
