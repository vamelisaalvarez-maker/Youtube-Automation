#!/bin/bash
# Fetches the free assets, the voice model and the Python tools into automation/.assets, .models and .venv (about 1 GB). Safe to run again.
# Needs: python3, node 20+, ffmpeg, espeak data comes with the Python package. Nothing here costs money or needs an account.
set -e; cd "$(dirname "$0")"; mkdir -p .assets/tex .assets/ph .models/kokoro .dl
[ -d .venv ] || python3 -m venv .venv; .venv/bin/pip -q install kokoro-onnx==0.7.0 faster-whisper==1.2.1 onnxruntime soundfile espeakng-loader scipy numpy pillow
(cd .assets; [ -d node_modules/three ] || (echo '{"private":true}' > package.json && npm i three@0.188.0 three-globe --no-audit --no-fund))
H=https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main   # Apache 2.0
[ -s .models/kokoro/model.onnx ] || curl -fsSL --retry 6 --retry-delay 20 -o .models/kokoro/model.onnx $H/onnx/model.onnx; [ -s .models/kokoro/h.bin ] || curl -fsSL --retry 6 --retry-delay 20 -o .models/kokoro/h.bin $H/voices/af_heart.bin
.venv/bin/python - <<'PY'
import glob, json, os, shutil, time, urllib.request as U, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G
Image.MAX_IMAGE_PIXELS = None; A = {"User-Agent": "shorts-asset-tool/1.0 (generic client)"}; o = ".assets/tex/"
get = lambda u: U.urlopen(U.Request(u, headers=A), timeout=90).read()
def dl(u, p):
    if not os.path.exists(p): open(p, "wb").write(get(u)); time.sleep(1)
    return p
def ph(n):
    p = f".dl/{n}.json"; dl(f"https://api.polyhaven.com/files/{n}", p); return json.load(open(p))
for n in ["kloofendal_48d_partly_cloudy_puresky", "qwantani_dusk_2_puresky", "studio_small_09", "belfast_sunset_puresky", "moonless_golf", "kloppenheim_06_puresky"]: dl(ph(n)["hdri"]["2k"]["hdr"]["url"], f".assets/ph/{n}.hdr")  # CC0
for n in ["concrete_floor_02", "rock_face_03", "sand_01", "red_sandstone_wall", "wood_table_001", "asphalt_02", "snow_02", "aerial_rocks_02", "clay_floor_001", "marble_01"]:  # CC0
    for k, s in (("Diffuse", "d"), ("nor_gl", "n"), ("Rough", "r")): Image.open(dl(ph(n)[k]["2k" if s == "d" else "1k"]["jpg"]["url"], f".dl/{n}_{s}.jpg")).convert("RGB").save(f"{o}{n}_{s}.jpg", quality=90)
for f in glob.glob("planet-maps/*.[jp][pn]g"): shutil.copy(f, o)  # Solar System Scope, CC BY 4.0, see planet-maps/CREDITS.md
for n in ("earth-topology.png", "earth-water.png"): Image.open(".assets/node_modules/three-globe/example/img/" + n).convert("L").convert("RGB").save(o + n)
R = np.random.default_rng(4); h, w = 1024, 2048  # own procedural Milky Way
def f(a0, n=7):
    s = np.zeros((h, w))
    for k in range(n):
        g = 2 ** (a0 + k)
        if g > w: break
        a = R.random((g // 2 + 1, g)); a = np.concatenate([a, a[:, :1]], 1); s += np.array(Image.fromarray((a * 255).astype("uint8")).resize((w, h), Image.BICUBIC)) / 255 * .55 ** k
    return (s - s.min()) / (s.max() - s.min())
y = np.linspace(-1, 1, h)[:, None]; band = np.exp(-((y + .05 * np.sin(np.linspace(0, 6.283, w))[None]) / .17) ** 2); c = band * (.35 + .9 * f(3) ** 1.6); dust = np.clip((f(3) - .47) * 5, 0, 1) * np.exp(-(y / .09) ** 2); c = np.clip(c * (1 - .8 * dust), 0, 1)
core = np.exp(-((np.linspace(-1, 1, w)[None]) / .35) ** 2) * band; sp = (R.random((h, w)) > .9965) * R.random((h, w)) ** 3 * (.25 + 1.2 * band); sp = G(sp, .6) * 2.2
rgb = np.stack([c * .62 + core * .25 + sp, c * .58 + core * .17 + sp, c * .70 + core * .1 + sp], -1) * .6 + np.array([.012, .014, .022]) * (.5 + f(2)[..., None]); Image.fromarray((np.clip(rgb, 0, 1) * 255).astype("uint8")).save(o + "milky.jpg", quality=93)
print(len(os.listdir(o)), "textures ready")
PY
echo "Ready. Next: automation/.venv/bin/python automation/studio.py status"
