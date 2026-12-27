#!/usr/bin/env python3
"""picture + mix -> final MP4 and cover image, into final-videos/<id>-<slug>/.   build.py S01 [...]   PARTS_DIR: where render.cjs wrote its parts"""
import os, subprocess, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from catalog import V
R = Path(__file__).resolve().parent.parent; P = Path(os.environ.get("PARTS_DIR", R / "automation/.parts")); F = R.parent / "assets/fonts/Archivo_800ExtraBold.ttf"
def cover(i, out):
    v = V[i]; subprocess.run(["node", R / "automation/engine/render.cjs", i, "--cover", str(v["cover_t"]), "--out", P], check=True)
    im = Image.open(P / f"{i}_cover_plate.jpg").convert("RGB"); d = ImageDraw.Draw(im); y = 1130
    for k, s in enumerate(v["cover"]):
        z = 260
        while d.textlength(s, ImageFont.truetype(F, z)) > 920: z -= 4
        d.text((540, y), s, font=ImageFont.truetype(F, z), fill="#ff6a1a" if k else "#f6f1e7", anchor="mt", stroke_width=14, stroke_fill="#0d1118"); y += int(z * .82) + 26
    im.save(out, quality=92)
for i in sys.argv[1:]:
    o = R / "final-videos" / f"{i}-{V[i]['slug']}"; o.mkdir(parents=True, exist_ok=True); mp4 = o / f"{i}-{V[i]['slug']}.mp4"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", P / i / "picture.mp4", "-i", R / f"music-and-sound-effects/{i}_mix.flac", "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-preset", "medium", "-profile:v", "high", "-crf", "20", "-maxrate", "9M", "-bufsize", "18M", "-r", "30", "-g", "60", "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-movflags", "+faststart", "-shortest", "-metadata", f"title={V[i]['slug']}", mp4], check=True)
    cover(i, o / "cover.jpg"); print(i, "built", f"{mp4.stat().st_size / 1e6:.1f} MB")
