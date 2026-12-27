#!/usr/bin/env python3
"""Original music, sound effects and final mix. Everything is synthesized here from math: no samples, no licenses, nothing for Content ID to match.
python3 automation/sound.py S01 [S02 ...]   needs voiceovers/<id>.wav and music-and-sound-effects/<id>_cues.json"""
import json, subprocess, sys
from pathlib import Path
import numpy as np
from scipy.io import wavfile
from scipy.ndimage import uniform_filter1d
from scipy.signal import butter, sosfilt, resample_poly, fftconvolve
R = Path(__file__).resolve().parent.parent; SR = 48000; M = R / "music-and-sound-effects"
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
t_ = lambda d: np.arange(int(d * SR)) / SR
def filt(x, f, kind="low", o=2): return sosfilt(butter(o, np.clip(np.array(f) / (SR / 2), 1e-4, .99), kind, output="sos"), x)
def put(buf, x, at, g=1.0, pan=0.0):
    i = int(at * SR)
    if i < 0: x = x[-i:]; i = 0
    x = x[: max(0, len(buf) - i)]
    buf[i:i + len(x), 0] += x * g * np.cos((pan + 1) * np.pi / 4) * 1.414; buf[i:i + len(x), 1] += x * g * np.sin((pan + 1) * np.pi / 4) * 1.414
def fade(x, a=.005, r=.05):
    n, m = max(1, int(a * SR)), max(1, int(r * SR)); x[:n] *= np.linspace(0, 1, n); x[-m:] *= np.linspace(1, 0, m); return x
def verb(st, rng, dec=2.4, wet=.3):
    n = int(dec * SR); env = np.exp(-np.arange(n) / SR * 6.9 / dec); out = st.copy()
    for c in (0, 1):
        ir = filt(rng.standard_normal(n) * env, 5200) ; ir[: int(.012 * SR)] = 0; ir /= np.sqrt((ir ** 2).sum()); out[:, c] += wet * fftconvolve(st[:, c], ir)[: len(st)]
    return out
MOODS = {  # chord roots relative to key, minor/major/sus voicings, tempo, texture levels: pad, pluck, bass, beat
    "wonder": ([(0, (0, 7, 12, 16, 19)), (-4, (0, 7, 12, 16, 23)), (-7, (0, 7, 14, 16, 19)), (-2, (0, 7, 12, 14, 19))], 92, (.9, .55, .5, .0)),
    "warm":   ([(0, (0, 7, 12, 16, 23)), (5, (0, 7, 12, 16, 19)), (-3, (0, 7, 12, 15, 19)), (-5, (0, 7, 12, 14, 19))], 96, (.75, .7, .5, .3)),
    "drive":  ([(0, (0, 7, 12, 15, 19)), (-4, (0, 7, 12, 16, 19)), (3, (0, 7, 12, 16, 19)), (-2, (0, 7, 12, 16, 19))], 112, (.55, .75, .7, .75)),
    "deep":   ([(0, (0, 7, 12, 15, 22)), (-4, (0, 7, 12, 16, 19)), (0, (0, 7, 14, 15, 19)), (-5, (0, 7, 12, 15, 19))], 80, (1.0, .35, .7, .2)),
    "pulse":  ([(0, (0, 7, 12, 14, 19)), (-2, (0, 7, 12, 16, 19)), (-4, (0, 7, 12, 16, 19)), (-2, (0, 7, 12, 14, 19))], 120, (.55, .8, .6, .7))}
def music(dur, root, mood, rng):
    ch, bpm, (pa, pl, ba, be) = MOODS[mood]; beat = 60 / bpm; bar = 4 * beat; buf = np.zeros((int((dur + 3) * SR), 2)); k = 0
    while k * bar < dur + .5:
        r, v = ch[k % 4]; at = k * bar; T = t_(bar + 1.2)
        for j, n in enumerate(v):  # pad: three detuned soft saws per voice, slow filter
            f = hz(root + 12 + r + n); x = sum(np.sin(2 * np.pi * f * d * T * h + rng.random() * 6) / h ** 1.7 for d in (.9972, 1, 1.0031) for h in range(1, 6))
            env = np.minimum(1, T / .9) * np.minimum(1, (T[-1] - T) / 1.1); put(buf, filt(x * env, 1500 + 500 * (k % 2)), at, .016 * pa, (j - 2) * .3)
        T = t_(bar * .98); f = hz(root + r); x = np.sin(2 * np.pi * f * T) + .35 * np.sin(4 * np.pi * f * T) + .1 * np.sin(6 * np.pi * f * T); put(buf, fade(x * np.exp(-T * .5), .02, .2), at, .085 * ba)
        lift = min(1, .45 + .55 * at / (dur * .6))
        for s in range(8 if mood in ("deep", "wonder") else 16):  # plucks
            st = bar / (8 if mood in ("deep", "wonder") else 16); n = v[[0, 2, 3, 4, 2, 3, 1, 4, 0, 3, 2, 4, 3, 2, 1, 3][s]] + (12 if s % 5 == 3 else 0); T = t_(.9); f = hz(root + 24 + r + n)
            x = (np.sin(2 * np.pi * f * T) + .3 * np.sin(4 * np.pi * f * T) * np.exp(-T * 9) + .12 * np.sin(2 * np.pi * f * 3.01 * T) * np.exp(-T * 22)) * np.exp(-T * 6.5); put(buf, fade(x, .003), at + s * st, .03 * pl * lift * (1 if s % 4 == 0 else .7), .55 * np.sin(s * 1.9))
        if be and k > 0:
            for b in range(4):
                T = t_(.32); x = np.sin(2 * np.pi * (46 * T + 7.5 * (1 - np.exp(-T * 28)))) * np.exp(-T * 11)
                if mood in ("drive", "pulse") or b in (0, 2): put(buf, fade(x, .001), at + b * beat, .17 * be)
                T = t_(.07); h = filt(rng.standard_normal(len(T)) * np.exp(-T * 70), 7000, "high"); put(buf, h, at + (b + .5) * beat, .035 * be, .25); 
                if mood in ("drive", "pulse"): put(buf, h, at + (b + .25) * beat, .015 * be, -.3)
        k += 1
    return verb(buf, rng, 2.6, .35)[: int(dur * SR)]
def sfx(k, p, rng):
    n = lambda T: rng.standard_normal(len(T))
    if k == "pop": T = t_(.22); f = hz(72 + [0, 2, 4, 7, 9, 12, 14][p % 7]); return .30 * fade((np.sin(2 * np.pi * f * T) + .4 * np.sin(4 * np.pi * f * T)) * np.exp(-T * 20) + .15 * filt(n(T), 3500, "high") * np.exp(-T * 160), .001)
    if k == "tick": T = t_(.12); return .4 * fade(np.sin(2 * np.pi * 2100 * T) * np.exp(-T * 70) + .7 * np.sin(2 * np.pi * 320 * T) * np.exp(-T * 42), .0008)
    if k == "boom": T = t_(1.9); return .62 * fade(np.sin(2 * np.pi * (38 * T + 9 * (1 - np.exp(-T * 14)))) * np.exp(-T * 2.6) + .35 * filt(n(T), 420) * np.exp(-T * 7) + .10 * filt(n(T), 3000) * np.exp(-T * 26), .001, .4)
    if k == "whoosh": T = t_(.75); e = np.exp(-((T - .34) / .15) ** 2); a, b = filt(n(T), (300, 1300), "band"), filt(n(T), (1300, 5200), "band"); return .42 * fade(e * (a * (1 - T / .75) + b * T / .75))
    if k == "rise": T = t_(1.1); e = (T / 1.1) ** 2.2; return .22 * fade(e * (filt(n(T), (900, 6500), "band") + .4 * np.sin(2 * np.pi * (180 * T + 210 * T ** 2))), .01, .03)
    if k == "shimmer": T = t_(1.8); return .10 * fade(sum(np.sin(2 * np.pi * hz(84 + j) * T + rng.random() * 6) * np.exp(-T * (2.2 + .5 * i)) * (T > .06 * i) for i, j in enumerate((0, 4, 7, 11, 14, 19))), .004, .5)
    if k == "rumble": T = t_(2.6); return .5 * fade(filt(n(T), (28, 110), "band", 3) * np.sin(np.pi * T / 2.6) ** 1.4 * 2.2, .1, .5)
    if k == "splash": T = t_(1.3); return .5 * fade(filt(n(T), (500, 6500), "band") * (np.exp(-T * 5) * .8 + .5 * np.exp(-((T - .2) / .1) ** 2)) + .5 * np.sin(2 * np.pi * (70 * T + 20 * (1 - np.exp(-T * 9)))) * np.exp(-T * 9), .003, .3)
    raise SystemExit("unknown sfx " + k)
def loud(p, extra="", out="-f null -"):
    r = subprocess.run(f'ffmpeg -hide_banner -y -i "{p}" -af "{extra}loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json" {out}', shell=True, capture_output=True, text=True).stderr; return json.loads(r[r.rindex("{"): r.rindex("}") + 1])
def main(i):
    c = json.loads((M / f"{i}_cues.json").read_text()); rng = np.random.default_rng(int(i[1:])); d = c["dur"]; N = int(d * SR)
    s, v = wavfile.read(R / f"voiceovers/{i}.wav"); v = v.astype(float) / (32768 if v.dtype == np.int16 else 1); v = v if v.ndim == 1 else v[:, 0]; v = resample_poly(v, SR, s)[:N]; v = np.pad(v, (0, N - len(v)))
    v = filt(v, 75, "high"); v += .22 * filt(v, 3200, "high", 1); lv = np.sqrt(uniform_filter1d(v ** 2, 480) + 1e-9); v *= np.minimum(1, (.14 / np.maximum(lv, .14)) ** .45); v *= .125 / np.sqrt((v[lv > .02] ** 2).mean())
    m = music(d, c["music"].get("root", 43), c["music"].get("mood", "wonder"), rng); m *= .062 / np.sqrt((m ** 2).mean())
    e = uniform_filter1d((lv > .012).astype(float), int(.22 * SR)); m *= (1 - .56 * np.clip(e, 0, 1))[:, None]  # duck under speech
    fx = np.zeros((N, 2)); [put(fx, sfx(x["k"], x.get("p", 0), rng), max(0, x["t"]), 1, .25 * np.sin(j * 2.1)) for j, x in enumerate(c["sfx"])]
    [put(fx, .35 * sfx("whoosh", 0, rng), max(0, t - .32), 1, .3 * (-1) ** j) for j, t in enumerate(c["cuts"][1:])]
    fx = verb(fx, rng, 1.4, .16) * (1 - .3 * np.clip(e, 0, 1))[:, None]; mix = v[:, None] + m + fx * .62; n = int(.25 * SR); mix[-n:] *= np.linspace(1, 0, n)[:, None]
    raw = M / f"{i}_raw.wav"; wavfile.write(raw, SR, (np.clip(mix * .7, -1, 1) * 32767).astype(np.int16)); mw = m / np.abs(m).max() * .7; wavfile.write(M / f"{i}_raw_m.wav", SR, (mw * 32767).astype(np.int16)); q = loud(raw)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", raw, "-af", f"loudnorm=I=-14:TP=-1.5:LRA=11:measured_I={q['input_i']}:measured_TP={q['input_tp']}:measured_LRA={q['input_lra']}:measured_thresh={q['input_thresh']}:offset={q['target_offset']}:linear=true", "-ar", "48000", "-c:a", "flac", M / f"{i}_mix.flac"], check=True)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", M / f"{i}_raw_m.wav", "-c:a", "libmp3lame", "-b:a", "192k", M / f"{i}_music.mp3"], check=True); raw.unlink(); (M / f"{i}_raw_m.wav").unlink(); z = loud(M / f"{i}_mix.flac"); print(i, f"{d:.1f}s mix {z['input_i']} LUFS, peak {z['input_tp']} dBTP")
if __name__ == "__main__": [main(i) for i in sys.argv[1:]]
