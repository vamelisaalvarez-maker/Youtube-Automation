"""Original music + sound effects, synthesised from scratch (no samples), then mixed under the voice.
usage: audio.py V01 <work_dir>   needs <work_dir>/V01.sfx.json (written by the renderer)"""
import json, sys, os, subprocess
import numpy as np, soundfile as sf
from pathlib import Path
from scipy.signal import butter, sosfilt, fftconvolve
ROOT = Path(__file__).resolve().parents[1]; CH = ROOT / "channels" / os.environ.get("CHANNEL", "channel_01_virtuverse")
vid, work = sys.argv[1], Path(sys.argv[2]); SR = 48000; rs = np.random.default_rng(int(vid[1:]))
cap = json.loads((CH / f"captions/{vid}.json").read_text()); cues = json.loads((work / f"{vid}.sfx.json").read_text())
D = cap["duration"]; N = int(D * SR); L = {l["key"]: l["start"] for l in cap["lines"]}; End = {l["key"]: l["end"] for l in cap["lines"]}
T = lambda d: np.arange(int(d * SR)) / SR
def filt(x, f, kind="low", o=2): return sosfilt(butter(o, f, kind, fs=SR, output="sos"), x)
def noise(d): return rs.standard_normal(int(d * SR))
def env(d, a=.005, r=None): t = T(d); return np.minimum(t / a, 1) * np.exp(-t / (r or d / 5))
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
# ---- instruments
def mallet(m, d=.9): t = T(d); f = hz(m); return (np.sin(2*np.pi*f*t) + .35*np.sin(2*np.pi*f*3.93*t)*np.exp(-t*18) + .12*np.sin(2*np.pi*f*9.2*t)*np.exp(-t*40)) * env(d, .003, .28)
def bell(m, d=1.8): t = T(d); f = hz(m); return (np.sin(2*np.pi*f*t) + .5*np.sin(2*np.pi*f*2.76*t)*np.exp(-t*5) + .25*np.sin(2*np.pi*f*5.4*t)*np.exp(-t*9)) * env(d, .002, .5)
def pluck(m, d=.6):
    n = int(SR / hz(m)); b = filt(rs.uniform(-1, 1, n), 4200); k = int(d * SR); out = np.empty(k + n); out[:n] = b
    for i in range(n, k + n, n): s = out[i-n:i]; e = min(n, k + n - i); out[i:i+e] = (.5 * (s + np.roll(s, 1)) * .985)[:e]
    return out[:k] * np.minimum(1, (d - T(d)[:k]) * 12)
def bass(m, d=.5): t = T(d); f = hz(m); return np.tanh(1.5*np.sin(2*np.pi*f*t) + .4*np.sin(4*np.pi*f*t)) * env(d, .008, d * .55)
def pad(ms, d): t = T(d); x = sum(np.sin(2*np.pi*hz(m)*t*(1+dt)) + .3*np.sin(4*np.pi*hz(m)*t*(1-dt)) for m in ms for dt in (-.002, .0025)); return x / len(ms) * np.minimum(1, t / .5) * np.minimum(1, (d - t) / .5)
shaker = lambda: filt(noise(.06), 6500, "high") * env(.06, .004, .018)
kick = lambda: np.sin(2*np.pi*(48*T(.25) + 60*(1-np.exp(-T(.25)*38))/38*1.0)) * env(.25, .002, .07)
snap = lambda: filt(noise(.12), [1200, 5200], "band") * env(.12, .001, .025)
buf = np.zeros((N + SR * 4, 2)); music = buf.copy(); fx = buf.copy()
def put(dst, x, t, g=1., pan=0.):
    i = int(t * SR); 
    if i < 0 or i >= len(dst): return
    x = x[:len(dst) - i]; dst[i:i+len(x), 0] += x * g * np.sqrt((1 - pan) / 2 * 1.0) * 1.414; dst[i:i+len(x), 1] += x * g * np.sqrt((1 + pan) / 2) * 1.414
# ---- scores: one per video, each in its own style
def score():
    if vid == "V01":   # snowy celesta waltz, minor until the bill is paid
        q = 60 / 104; bar = 3 * q; ch = [[50,53,57],[46,50,53],[43,46,50],[45,49,52]]; maj = [[48,52,55],[53,57,60],[45,48,52],[43,47,50]]; mel = [[74,77,81],[77,74,70],[70,74,79],[73,76,81]]; mm = [[76,79,84],[81,77,72],[76,72,81],[79,74,83]]
        for b in range(int(D / bar) + 1):
            t = b * bar; happy = t >= L["back"] - .5; c, m = (maj if happy else ch)[b % 4], (mm if happy else mel)[b % 4]
            put(music, pad([x + 12 for x in c], bar + .5), t, .05); put(music, bass(c[0] - 12 if c[0] > 47 else c[0], .9), t, .22)
            for k in (1, 2): [put(music, pluck(n + 12, .4), t + k * q, .10, .3) for n in c[1:]]
            for k in range(3): put(music, bell(m[k] + (12 if b % 8 > 5 else 0)), t + k * q + (q / 2 if b % 2 and k == 2 else 0), .10, -.35 + .3 * k)
            if happy: [put(music, shaker(), t + k * q / 2, .10, .4) for k in range(6)]; put(music, kick(), t, .4)
        return [(L["xmas"] - .1, L["xmas"] + .5, .5), (L["pay"] - .3, L["pay"] + .2, .35)]
    if vid == "V02":   # bouncy pizzicato shop tune
        q = 60 / 118; bar = 4 * q; ch = [[48,52,55],[45,48,52],[53,57,60],[43,47,50]]; mel = [[76,0,79,76,72,0,74,76],[72,0,76,72,69,0,71,72],[77,0,81,77,72,0,74,77],[74,79,0,74,71,0,74,0]]
        for b in range(int(D / bar) + 1):
            t = b * bar; c = ch[b % 4]; low = L["guess"] - .2 < t < L["swap"]
            for k in range(4): put(music, bass(c[0] - 12 if k % 2 == 0 else c[2] - 12, .32), t + k * q, .24); put(music, snap() if k % 2 else kick(), t + k * q, .10 if k % 2 else .5)
            for k in range(4): [put(music, pluck(n + 12, .25), t + (k + .5) * q, .13, .35) for n in c]
            for k in range(8):
                put(music, shaker(), t + k * q / 2, .07, -.4)
                if mel[b % 4][k] and not low: put(music, mallet(mel[b % 4][k]), t + k * q / 2, .13, -.2)
        return [(L["form"] - .1, L["quote"], .15)]
    q = 60 / 100; bar = 4 * q; ch = [[45,48,52],[50,53,57],[52,56,59],[45,48,52]]; mel = [[69,72,76,0,75,76,0,72],[74,77,81,0,80,81,0,77],[76,80,83,0,82,83,0,80],[81,76,72,0,71,69,0,0]]
    for b in range(int(D / bar) + 1):   # sneaky tip-toe swing
        t = b * bar; c = ch[b % 4]; night = L["outside"] < t < L["site"]; sw = q * .66
        for k in range(4): put(music, bass(c[0] - 12 + [0, 7, 0, 7][k], .3), t + k * q, .26)
        for k in range(4): [put(music, pluck(n + 12, .22), t + k * q + sw, .13, .3) for n in c]; put(music, shaker(), t + k * q + sw, .09, -.4); put(music, snap(), t + k * q, .12 if k % 2 else 0)
        for k in range(8):
            if mel[b % 4][k] and (not night or k % 2 == 0): put(music, mallet(mel[b % 4][k] - (12 if night else 0)), t + (k // 2) * q + (k % 2) * sw, .14, -.2)
    return [(L["door"] - .15, L["back"] + .2, .0), (End["wall"] - .15, End["wall"] + .25, .1)]
dips = score()
# ---- effects
def sweep(a, b, d, w=.5): t = T(d); x = noise(d); y = np.zeros_like(x); n = 24; h = len(x) // n + 1
def whoosh(d=.55, lo=300, hi=3200):
    x = noise(d); k = 12; out = np.zeros_like(x); t = np.linspace(0, 1, len(x)); 
    for i in range(k): c = lo * (hi / lo) ** (i / (k - 1)); out += filt(x, [c * .8, min(c * 1.25, 20000)], "band") * np.exp(-((t - i / (k - 1) * .8 - .1) / .16) ** 2)
    return out * .9
def tone(fs, d, r, w=np.sin): t = T(d); return sum(w(2*np.pi*f*t) for f in fs) / len(fs) * env(d, .004, r)
def glide(a, b, d): t = T(d); f = a * (b / a) ** (t / d); return np.sin(2*np.pi*np.cumsum(f) / SR) * np.minimum(1, t / .01) * np.minimum(1, (d - t) / .05)
def many(f, n, d, g=.5):
    x = np.zeros(int((d + 1.5) * SR))
    for _ in range(n): y = f() * rs.uniform(.4, 1); i = int(rs.uniform(0, d) * SR); x[i:i+len(y)] += y[:len(x) - i]
    return x * g
def voicey(f0, d): t = T(d); s = np.sign(np.sin(2*np.pi*f0*(1 + .05*np.sin(9*t))*t)) * .4; return filt(s, [500, 1500], "band") * np.sin(np.pi * t / d) ** 1.5
FX = {
 "whoosh": lambda: whoosh(), "whooshdown": lambda: whoosh(.5)[::-1], "thud": lambda: tone([62, 95], .5, .11) * 1.3 + np.pad(filt(noise(.09), 700) * env(.09, .001, .03) * 2, (0, int(.5*SR) - int(.09*SR))),
 "clank": lambda: tone([420, 1130, 1870], .5, .08) + np.pad(tone([140], .2, .04), (0, int(.5*SR) - int(.2*SR))), "hit": lambda: tone([85, 128], .8, .18) * 1.4, "pop": lambda: glide(320, 900, .09) * .8, "tick": lambda: tone([2100, 3150], .05, .012), "ticks": lambda: np.concatenate([np.pad(tone([1900], .05, .012), (0, int(.27*SR))) for _ in range(5)]),
 "ding": lambda: bell(88) * .7 + bell(95) * .4, "ping": lambda: bell(91, 1.) * .6, "bell": lambda: np.concatenate([bell(93, .14), bell(98, 1.4)]) * .8, "bells": lambda: many(lambda: bell(rs.choice([86, 91, 93, 98]), 1.), 9, .9, .4), "sparkle": lambda: many(lambda: bell(rs.choice([96, 98, 100, 103, 105]), .8), 10, .6, .3),
 "switch": lambda: tone([1500, 700], .06, .01), "powerdown": lambda: glide(420, 45, .9) * .55 + whoosh(.9)[::-1] * .2, "powerup": lambda: glide(120, 620, .6) * .35 + np.pad(tone([1500, 700], .06, .01), (0, int(.6*SR) - int(.06*SR))), "buzz": lambda: filt(np.sign(np.sin(2*np.pi*118*T(.45))), 1500) * .4 * np.minimum(1, (.45 - T(.45)) * 20), "wrong": lambda: filt(np.sign(np.sin(2*np.pi*165*T(.16))), 1300) * .35 * np.minimum(1, (.16 - T(.16)) * 40),
 "keys": lambda: many(lambda: filt(noise(.03), [900, 5000], "band") * env(.03, .001, .008), 20, 2.0, .7), "coins": lambda: many(lambda: tone([rs.uniform(3200, 5200), rs.uniform(5600, 7800)], .3, .05), 20, 1.4, .35), "wheels": lambda: filt(noise(2.2), [250, 900], "band") * np.sin(np.pi * T(2.2) / 2.2) * .5,
 "inflate": lambda: filt(noise(.9), [500, 2800], "band") * np.sin(np.pi * T(.9) / .9) * .6 + glide(130, 420, .9) * .22, "crickets": lambda: sum(np.pad(np.sin(2*np.pi*4300*T(.35)) * (np.sin(2*np.pi*26*T(.35)) > 0) * np.sin(np.pi*T(.35)/.35), (int(i*.8*SR), int((5.2 - i*.8)*SR)))[:int(5.4*SR)] for i in range(6)) * .25,
 "step": lambda: tone([190], .08, .02), "steps": lambda: np.concatenate([np.pad(tone([170 + 40 * (i % 2)], .08, .02), (0, int(.235*SR))) for i in range(11)]), "boing": lambda: glide(210, 520, .22) * .5,
 "cheer": lambda: many(lambda: voicey(rs.uniform(170, 420), rs.uniform(.35, .7)), 26, .8, .28), "chatter": lambda: many(lambda: voicey(rs.uniform(110, 260), rs.uniform(.12, .3)), 60, 3.4, .16)}
for t, k, g in cues["sfx"]: put(fx, FX[k](), max(0, t), g * .5, 0 if k in ("thud", "hit") else rs.uniform(-.2, .2))
# ---- room, ducking, mix
ir = noise(.9) * np.exp(-T(.9) * 7); ir = filt(ir, [300, 6000], "band"); ir /= np.sqrt((ir ** 2).sum()); wet = np.stack([fftconvolve((music * .5 + fx * .5)[:, c], ir)[:len(buf)] for c in (0, 1)], 1)
v, sr = sf.read(CH / f"voiceovers/{vid}.wav"); v = np.interp(np.arange(0, len(v), sr / SR), np.arange(len(v)), v); v = filt(v, 75, "high"); v += .22 * filt(v, 3200, "high", 1); a = np.abs(v); lvl = np.maximum(filt(a, 12), 0) + 1e-4; v = v * np.minimum(1.0, (.11 / lvl) ** .35 + .0); v = v / np.sqrt((v[a > .02] ** 2).mean()) * .125
voice = np.zeros(len(buf)); voice[:min(len(v), N)] = v[:N]; duck = 1 - .55 * np.clip(filt(np.abs(voice), 3) / .05, 0, 1)
t = np.arange(len(buf)) / SR; g = np.ones(len(buf)); 
for a0, b0, lv in dips: g *= 1 - (1 - lv) * np.clip((t - a0) / .08, 0, 1) * np.clip((b0 - t) / .15 + 1, 0, 1)
g *= np.clip((D - t) / .5, 0, 1); norm = lambda x, r: x / np.sqrt((x[:N] ** 2).mean()) * r
mus = norm(music, .05) * (g * duck)[:, None]; mix = (mus + fx * .34 * (.6 + .4 * duck)[:, None] + wet * .05 * g[:, None] + voice[:, None] * 1.0)[:N]
sf.write(CH / f"music/{vid}_music.wav", mus[:N], SR); pre = work / f"{vid}.premix.wav"; sf.write(pre, np.tanh(mix * 1.1) / 1.1, SR)
m = json.loads(subprocess.run(["ffmpeg", "-i", pre, "-af", "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"], capture_output=True, text=True).stderr.rsplit("{", 1)[1].join(["{", ""]).split("}")[0] + "}")
af = f"loudnorm=I=-14:TP=-1.5:LRA=11:measured_I={m['input_i']}:measured_TP={m['input_tp']}:measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true,aresample=48000"
if len(sys.argv) > 3 and sys.argv[3] == "mux":
    slug = json.loads((CH / "scripts/scripts.json").read_text())[vid]["slug"]; out = CH / f"final_videos/{vid}_{slug}.mp4"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", work / f"{vid}.silent.mp4", "-i", pre, "-map", "0:v", "-map", "1:a", "-af", af, "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-profile:v", "high", "-pix_fmt", "yuv420p", "-g", "60", "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-movflags", "+faststart", "-shortest", out], check=True); print("wrote", out.name)
print(vid, "premix loudness", m["input_i"], "peak", m["input_tp"])
