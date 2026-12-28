"""Narration: one WAV per video plus word timings.  usage: voice.py V01 [V02 ...]
Voice: Kokoro-82M (Apache-2.0), run locally. Timings: faster-whisper, matched back to the script words."""
import json, re, sys, os, difflib
import numpy as np, soundfile as sf
from pathlib import Path
from kokoro_onnx import Kokoro
from faster_whisper import WhisperModel
ROOT = Path(__file__).resolve().parents[1]; CH = ROOT / "channels" / os.environ.get("CHANNEL", "channel_01_virtuverse")
M = Path(os.environ.get("MODEL_DIR", ROOT / "models"))
GAP = {"default": 0.16}
scripts = json.loads((CH / "scripts/scripts.json").read_text())
tts = Kokoro(str(M / "kokoro-v1.0.onnx"), str(M / "voices-v1.0.bin"))
asr = WhisperModel("base.en", device="cpu", compute_type="int8")
norm = lambda w: re.sub(r"[^a-z0-9]", "", w.lower())
for vid in sys.argv[1:]:
    s = scripts[vid]; parts, lines, t = [np.zeros(int(24000 * .12), np.float32)], [], .12
    for key, text in s["lines"]:
        a, sr = tts.create(text, voice=s["voice"], speed=s["speed"], lang="en-us")
        a = a.astype(np.float32); loud = np.where(np.abs(a) > .01)[0]
        a = a[max(0, loud[0] - 480): loud[-1] + 1200]                     # trim model padding
        words = text.split()
        heard = [w for g in asr.transcribe(np.interp(np.arange(0, len(a), 1.5), np.arange(len(a)), a).astype(np.float32), word_timestamps=True)[0] for w in g.words]
        n = len(words); at = [None] * n
        for b in difflib.SequenceMatcher(None, [norm(w) for w in words], [norm(w.word) for w in heard]).get_matching_blocks():
            for i in range(b.size): at[b.a + i] = (heard[b.b + i].start, heard[b.b + i].end)
        dur = len(a) / sr; known = [(-1, 0., 0.)] + [(i, *x) for i, x in enumerate(at) if x] + [(n, dur, dur)]
        for (i0, _, e0), (i1, s1, _) in zip(known, known[1:]):              # spread unmatched words by length
            miss = list(range(i0 + 1, i1))
            if miss:
                c = np.cumsum([0] + [len(words[m]) + 1 for m in miss]); span = max(s1 - e0, .05)
                for j, m in enumerate(miss): at[m] = (e0 + span * c[j] / c[-1], e0 + span * c[j + 1] / c[-1])
        lines.append(dict(key=key, start=round(t, 3), end=round(t + dur, 3), text=text,
                          words=[dict(w=w, s=round(t + a0, 3), e=round(t + a1, 3)) for w, (a0, a1) in zip(words, at)]))
        gap = s.get("gaps", {}).get(key, GAP["default"]); parts += [a, np.zeros(int(sr * gap), np.float32)]; t += dur + gap
    audio = np.concatenate(parts); sf.write(CH / f"voiceovers/{vid}.wav", audio, 24000)
    (CH / f"captions/{vid}.json").write_text(json.dumps(dict(duration=round(t, 3), lines=lines), indent=1))
    print(vid, round(t, 1), "s", [(l["key"], l["start"]) for l in lines])
