#!/usr/bin/env python3
"""Checks every finished MP4 the way a strict editor would. Writes qa_report.json beside each video. Exit code 1 if anything fails.   qa.py S01 [...]
Set NO_LISTEN=1 to skip the speech check (needs faster-whisper)."""
import difflib, json, os, re, subprocess, sys
from pathlib import Path
from catalog import V
R = Path(__file__).resolve().parent.parent; bad = 0; ear = None
ff = lambda *a: subprocess.run(["ffmpeg", "-hide_banner", "-nostats", *map(str, a)], capture_output=True, text=True).stderr
norm = lambda s: re.sub(r"[^a-z0-9 ]", "", s.lower().replace("-", " ")).split()
for i in sys.argv[1:]:
    d = R / "final-videos" / f"{i}-{V[i]['slug']}"; f = d / f"{i}-{V[i]['slug']}.mp4"; p = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", f], capture_output=True, text=True).stdout)
    v = next(s for s in p["streams"] if s["codec_type"] == "video"); a = next(s for s in p["streams"] if s["codec_type"] == "audio"); dur = float(p["format"]["duration"]); vo = json.loads((R / f"voiceovers/{i}.json").read_text()); C = {}
    C["1080x1920 H.264 yuv420p"] = (v["width"], v["height"], v["codec_name"], v["pix_fmt"]) == (1080, 1920, "h264", "yuv420p"); C["constant 30 fps"] = v["r_frame_rate"] == v["avg_frame_rate"] == "30/1"
    C["20 to 45 seconds"] = 20 <= dur <= 45; C["length matches narration"] = abs(dur - vo["duration"]) < .15; C["AAC 48 kHz stereo"] = (a["codec_name"], a["sample_rate"], a["channels"]) == ("aac", "48000", 2)
    C["video and audio end together"] = abs(float(v["duration"]) - float(a["duration"])) < .12
    n = int(re.findall(r"frame=\s*(\d+)", subprocess.run(["ffmpeg", "-hide_banner", "-v", "error", "-stats", "-i", f, "-f", "null", "-"], capture_output=True, text=True).stderr)[-1]); C["every frame decodes"] = abs(n - round(dur * 30)) <= 2
    s = ff("-i", f, "-vf", "scale=270:-1,blackdetect=d=0.1:pix_th=0.03:pic_th=0.995,freezedetect=n=-62dB:d=0.7", "-af", "silencedetect=n=-45dB:d=0.8,ebur128=peak=true", "-f", "null", "-"); C["no black frames"] = "black_start" not in s; C["no frozen picture"] = "freeze_start" not in s; C["no dead air"] = "silence_start" not in s
    I = float(re.findall(r"I:\s+(-?[\d.]+) LUFS", s)[-1]); T = float(re.findall(r"Peak:\s+(-?[\d.]+) dBFS", s)[-1]); C["loudness -14 LUFS +/-1"] = abs(I + 14) <= 1; C["true peak under -1 dBTP"] = T <= -1
    srt = (R / f"captions/{i}.srt").read_text(); ts = [int(h) * 3600 + int(m) * 60 + int(x) + int(y) / 1000 for h, m, x, y in re.findall(r"(\d+):(\d+):(\d+),(\d+)", srt)]; C["captions in order and inside the video"] = ts == sorted(ts) and ts[-1] <= dur
    said = " ".join(l["text"] for l in vo["lines"]); cap = " ".join(x for x in srt.splitlines() if x and "-->" not in x and not x.isdigit()); C["captions match the script"] = norm(cap) == norm(said)
    r = None
    if not os.environ.get("NO_LISTEN"):
        if ear is None: from faster_whisper import WhisperModel; ear = WhisperModel("small.en", device="cpu", compute_type="int8", cpu_threads=2)
        import numpy as np; w = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", f, "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], capture_output=True).stdout, np.int16).astype(np.float32) / 32768
        heard = " ".join(x.text for x in ear.transcribe(w, beam_size=5)[0]); r = difflib.SequenceMatcher(None, norm(said), norm(heard)).ratio(); C["speech understood over music (90%+)"] = r >= .9
    ok = all(C.values()); bad += not ok; (d / "qa_report.json").write_text(json.dumps({"video": f.name, "passed": ok, "seconds": round(dur, 2), "frames": n, "size_mb": round(f.stat().st_size / 1e6, 1), "loudness_lufs": I, "true_peak_dbtp": T, "speech_match": r and round(r, 3), "checks": C}, indent=1)); print(i, "PASS" if ok else "FAIL", f"{dur:.1f}s {I} LUFS {T} dBTP match {r and round(r, 2)}", [k for k, x in C.items() if not x], flush=True)
sys.exit(bool(bad))
