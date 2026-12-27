#!/usr/bin/env python3
"""Script line -> narration (Kokoro-82M, Apache-2.0, runs locally) -> word times (Whisper, used as an independent listener).
Usage: voice.py S01 [S02 ...]. Writes voiceovers/<id>.wav, voiceovers/<id>.json, captions/<id>.srt
Script markup {display|spoken} shows digits in captions and speaks words."""
import difflib, json, os, re, sys
from pathlib import Path
import numpy as np, onnxruntime as ort, soundfile as sf, espeakng_loader
from scipy.signal import resample_poly
from kokoro_onnx.tokenizer import Tokenizer
from kokoro_onnx.config import EspeakConfig
from faster_whisper import WhisperModel

ROOT = Path(__file__).resolve().parent.parent
K = Path(os.environ.get("KOKORO_DIR", ROOT / "automation/.models/kokoro"))
VOICE, LANG, SPEED, SR, LEAD, GAP, TAIL = "h.bin", "en-us", 1.06, 24000, 0.12, 0.20, 0.9
LONG_GAP = {("S01", 2): .35, ("S04", 5): .5, ("S05", 2): 1.30, ("S06", 5): .45, ("S08", 5): .45, ("S09", 5): .5, ("S10", 0): .4, ("S03", 1): .35, ("S07", 6): .35}
tk = Tokenizer(EspeakConfig(lib_path=espeakng_loader.get_library_path(), data_path=espeakng_loader.get_data_path()))
tts = ort.InferenceSession(str(K / "model.onnx")); style = np.fromfile(K / VOICE, dtype=np.float32).reshape(-1, 1, 256)
ear = WhisperModel("small.en", device="cpu", compute_type="int8")
norm = lambda w: re.sub(r"[^a-z0-9]", "", w.lower())


def tokens(line):
    """[(shown word, spoken words)]"""
    out = []
    for m in re.finditer(r"\{([^|]+)\|([^}]+)\}(\S*)|(\S+)", line):
        out.append((m[1] + (m[3] or ""), m[2].split()) if m[1] else (m[4], [m[4]]))
    return out


def speak(text):
    ids = tk.tokenize(tk.phonemize(text, LANG))
    a = tts.run(None, {"input_ids": [[0, *ids, 0]], "style": style[len(ids)], "speed": np.array([SPEED], np.float32)})[0].squeeze()
    on = np.flatnonzero(np.abs(a) > 0.012)
    return a[max(0, on[0] - 480): on[-1] + 1900]


def times(a, toks):
    segs, _ = ear.transcribe(resample_poly(a, 2, 3).astype(np.float32), word_timestamps=True, beam_size=5)
    heard = [w for s in segs for w in s.words]
    spoken = [(i, w) for i, (_, ws) in enumerate(toks) for w in ws]
    A, B, dur = [norm(w) for _, w in spoken], [norm(w.word) for w in heard], len(a) / SR
    at = [None] * len(A)
    for x, y, n in difflib.SequenceMatcher(None, A, B, autojunk=False).get_matching_blocks():
        for k in range(n): at[x + k] = (heard[y + k].start, heard[y + k].end)
    i = 0  # spread words the listener wrote differently (digits) between their neighbours, by length
    while i < len(at):
        if at[i] is None:
            j = i
            while j < len(at) and at[j] is None: j += 1
            lo, hi = (at[i - 1][1] if i else 0.02), (at[j][0] if j < len(at) else dur - .06)
            hi = max(hi, lo + .05 * (j - i)); tot = sum(len(A[k]) + 1 for k in range(i, j)); p = lo
            for k in range(i, j):
                q = p + (hi - lo) * (len(A[k]) + 1) / tot; at[k] = (p, q); p = q
            i = j
        else: i += 1
    words = []
    for t, (shown, _) in enumerate(toks):
        idx = [k for k, (o, _) in enumerate(spoken) if o == t]
        words.append([shown, at[idx[0]][0], at[idx[-1]][1]])
    return words, "".join(w.word for w in heard).strip()


def ts(t): return f"{int(t//3600):02}:{int(t//60)%60:02}:{int(t)%60:02},{int(round(t%1*1000))%1000:03}"


def main(vid):
    s = json.loads((ROOT / "scripts/batch1.json").read_text())[vid]
    pos, buf, lines = LEAD, [np.zeros(int(LEAD * SR), np.float32)], []
    for n, raw in enumerate(s["lines"]):
        toks = tokens(raw); a = speak(" ".join(w for _, ws in toks for w in ws)); words, heard = times(a, toks)
        d = len(a) / SR; gap = LONG_GAP.get((vid, n), GAP)
        lines.append({"start": pos, "end": pos + d, "text": " ".join(w for w, _ in toks), "heard": heard,
                      "words": [[w, round(pos + x, 3), round(pos + y, 3)] for w, x, y in words]})
        buf += [a, np.zeros(int(gap * SR), np.float32)]; pos += d + int(gap * SR) / SR
    buf.append(np.zeros(int((TAIL - GAP) * SR), np.float32)); a = np.concatenate(buf); total = len(a) / SR
    a *= 0.89 / np.abs(a).max()
    sf.write(ROOT / f"voiceovers/{vid}.wav", a, SR)
    chunks = []
    for L in lines:  # caption chunks: at most 4 words or 22 characters, break at punctuation
        cur = []
        for w in L["words"]:
            if cur and (len(cur) == 4 or len(" ".join(x[0] for x in cur + [w])) > 22 or cur[-1][0][-1] in ".?!,"): chunks.append(cur); cur = []
            cur.append(w)
        chunks.append(cur)
    for a_, b_ in zip(chunks, chunks[1:]):  # hold each chunk until the next, up to 0.6 s
        a_[-1][2] = round(min(b_[0][1], a_[-1][2] + .6), 3)
    json.dump({"id": vid, "title": s["title"], "duration": total, "lines": lines, "chunks": chunks}, (ROOT / f"voiceovers/{vid}.json").open("w"), indent=1)
    srt = "\n".join(f"{i}\n{ts(c[0][1])} --> {ts(c[-1][2])}\n{' '.join(w[0] for w in c)}\n" for i, c in enumerate(chunks, 1))
    (ROOT / f"captions/{vid}.srt").write_text(srt)
    print(vid, f"{total:.1f}s", "| heard:", " / ".join(l["heard"] for l in lines), flush=True)


for v in sys.argv[1:]: main(v)
