#!/usr/bin/env python3
"""One command for the whole production line. Each step is logged to automation/logs/pipeline.jsonl; finished steps are skipped.
  studio.py make S11            voice, picture, sound, build, package, quality check
  studio.py make S11 --from sound   redo from one step on
  studio.py status              what is done, what is missing
Stops at the first failure and never publishes. Publishing is publish.py, after your approval."""
import datetime as dt, json, os, subprocess, sys, time
from pathlib import Path
from catalog import V
R = Path(__file__).resolve().parent.parent; A = R / "automation"; LOG = A / "logs/pipeline.jsonl"; PARTS = Path(os.environ.get("PARTS_DIR", A / ".parts")); os.environ.setdefault("PARTS_DIR", str(PARTS)); os.environ.setdefault("ASSET_DIR", str(A / ".assets")); os.environ.setdefault("KOKORO_DIR", str(A / ".models/kokoro"))
def steps(i):
    d = R / "final-videos" / f"{i}-{V[i]['slug']}"; py = sys.executable
    return [("voice", [py, A / "voice.py", i], R / f"voiceovers/{i}.json"), ("picture", ["node", A / "engine/render.cjs", i, "--workers", "3", "--out", PARTS], PARTS / i / "picture.mp4"), ("sound", [py, A / "sound.py", i], R / f"music-and-sound-effects/{i}_mix.flac"), ("build", [py, A / "build.py", i], d / f"{i}-{V[i]['slug']}.mp4"), ("package", [py, A / "package.py", i], d / "metadata.json"), ("quality", [py, A / "qa.py", i], d / "qa_report.json")]
def main(a):
    if a[:1] == ["status"]:
        for i in V:
            q = steps(i)[-1][2]; print(i, V[i]["slug"], "|", ", ".join(n for n, _, o in steps(i) if n not in ("picture", "sound") and not o.exists()) and "missing: " + ", ".join(n for n, _, o in steps(i) if n not in ("picture", "sound") and not o.exists()) or ("PASSED" if json.loads(q.read_text())["passed"] else "FAILED QUALITY CHECK"))
        return
    if a[:1] != ["make"] or len(a) < 2 or a[1] not in V: raise SystemExit(__doc__)
    i = a[1]; names = [s[0] for s in steps(i)]; f = names.index(a[a.index("--from") + 1]) if "--from" in a else 99; LOG.parent.mkdir(exist_ok=True)
    for n, (name, cmd, out) in enumerate(steps(i)):
        if out.exists() and n < f: print("skip", name); continue
        t = time.time(); r = subprocess.run([str(c) for c in cmd]); ok = r.returncode == 0 and out.exists(); LOG.open("a").write(json.dumps(dict(at=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), id=i, step=name, ok=ok, seconds=round(time.time() - t))) + "\n"); print("ok" if ok else "FAILED", name)
        if not ok: raise SystemExit(1)
        f = min(f, n + 1)  # everything after a rebuilt step is stale
    print(i, "is ready for your review. It is not published.")
if __name__ == "__main__": main(sys.argv[1:])
