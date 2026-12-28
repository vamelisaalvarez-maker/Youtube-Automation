"""Technical check of finished Shorts.  usage: qa.py V01 V02 V03   -> reports/qa_<id>.json; exits 1 if anything fails."""
import json, re, subprocess as sp, sys, hashlib, difflib
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
ROOT = Path(__file__).resolve().parents[1]; CH = ROOT / "channels/channel_01_virtuverse"
ff = lambda *a: sp.run(["ffmpeg", "-hide_banner", "-nostats", *a], capture_output=True, text=True)
norm = lambda s: re.sub(r"[^a-z0-9 ]", "", s.lower().replace("-", " ")).split()
def check(v):
    f = next((CH / "final_videos").glob(v + "_*.mp4")); p = json.loads(sp.run(["ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", f], capture_output=True, text=True).stdout)
    V = next(s for s in p["streams"] if s["codec_type"] == "video"); A = next(s for s in p["streams"] if s["codec_type"] == "audio"); dur = float(p["format"]["duration"]); cap = json.loads((CH / f"captions/{v}.json").read_text()); r = {}
    def add(k, ok, val): r[k] = dict(ok=bool(ok), value=val)
    add("size 1080x1920", (V["width"], V["height"]) == (1080, 1920), f'{V["width"]}x{V["height"]}'); add("frame rate 30", V["r_frame_rate"] == "30/1", V["r_frame_rate"]); add("H.264 yuv420p", V["codec_name"] == "h264" and V["pix_fmt"] == "yuv420p", V["codec_name"] + " " + V["pix_fmt"]); add("AAC 48 kHz stereo", A["codec_name"] == "aac" and A["sample_rate"] == "48000" and A["channels"] == 2, f'{A["codec_name"]} {A["sample_rate"]} {A["channels"]}ch')
    add("length 20-60 s", 20 <= dur <= 60, round(dur, 2)); add("picture and sound same length", abs(float(V["duration"]) - float(A["duration"])) < .15, round(float(V["duration"]) - float(A["duration"]), 3)); add("all frames present", abs(int(V["nb_frames"]) - round(cap["duration"] * 30)) <= 2, int(V["nb_frames"]))
    d = ff("-v", "error", "-xerror", "-i", f, "-f", "null", "-"); add("decodes without errors", d.returncode == 0 and not d.stderr.strip(), d.stderr[:200])
    x = ff("-i", f, "-vf", "scale=270:-1,blackdetect=d=0.05:pix_th=0.06,freezedetect=n=-60dB:d=0.7", "-af", "silencedetect=n=-45dB:d=1.2,ebur128=peak=true", "-f", "null", "-").stderr
    add("no black frames", "black_start" not in x, re.findall(r"black_start:\S+", x)); add("no frozen picture", "freeze_start" not in x, re.findall(r"freeze_start: \S+", x)); add("no silent gaps", "silence_start" not in x, re.findall(r"silence_start: \S+", x))
    I = float(re.findall(r"I:\s+(-?[\d.]+) LUFS", x)[-1]); pk = float(re.findall(r"Peak:\s+(-?[\d.]+) dBFS", x)[-1]); add("loudness -14 LUFS (+/-1)", abs(I + 14) <= 1, I); add("true peak under -1 dBTP", pk <= -1, pk)
    import numpy as np; from faster_whisper import WhisperModel
    pcm = np.frombuffer(sp.run(["ffmpeg", "-v", "error", "-i", f, "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], capture_output=True).stdout, np.float32)
    heard = norm(" ".join(s.text for s in WhisperModel("base.en", device="cpu", compute_type="int8", cpu_threads=2).transcribe(pcm)[0])); want = norm(" ".join(l["text"] for l in cap["lines"])); m = difflib.SequenceMatcher(None, want, heard).ratio(); add("narration understood in the final mix", m > .75, round(m, 3))
    ws = [w for l in cap["lines"] for w in l["words"]]; add("caption times in order", all(a["s"] <= b["s"] + .001 for a, b in zip(ws, ws[1:])) and ws[-1]["e"] <= dur, f"{len(ws)} words"); add("file under 256 MB", f.stat().st_size < 256e6, f"{f.stat().st_size / 1e6:.1f} MB")
    out = dict(video=v, file=f.name, sha256=hashlib.sha256(f.read_bytes()).hexdigest(), passed=all(c["ok"] for c in r.values()), checks=r); (ROOT / f"reports/qa_{v}.json").write_text(json.dumps(out, indent=1)); return out
if __name__ == "__main__":
    ok = True
    with ThreadPoolExecutor(3) as ex:
        for o in ex.map(check, sys.argv[1:]): print(o["video"], "PASS" if o["passed"] else "FAIL", {k: c["value"] for k, c in o["checks"].items()} if o["passed"] else {k: c for k, c in o["checks"].items() if not c["ok"]}); ok &= o["passed"]
    sys.exit(not ok)
