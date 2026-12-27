"""Upload ledger: stops duplicate uploads and only calls a video uploaded when YouTube returned an ID.
  ledger.py check V01                                  may this file be uploaded?
  ledger.py attempt V01 --error "quotaExceeded"        record a failed attempt
  ledger.py uploaded V01 --id VIDEO_ID --privacy private   record YouTube's answer
  ledger.py verified V01 --privacy private --status processed   record what YouTube says afterwards"""
import argparse, datetime as dt, hashlib, json, re
from pathlib import Path
CH = Path(__file__).resolve().parents[1] / "channels/channel_01_virtuverse"; F = CH / "upload_records/ledger.json"
a = argparse.ArgumentParser(); a.add_argument("cmd", choices=["check", "attempt", "uploaded", "verified", "list"]); a.add_argument("video", nargs="?")
for o in ("id", "error", "privacy", "status"): a.add_argument("--" + o)
a = a.parse_args(); L = json.loads(F.read_text()) if F.exists() else []; now = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
if a.cmd == "list": [print(e["video"], e["state"], e.get("url", "")) for e in L]; raise SystemExit
mp4 = next((CH / "final_videos").glob(a.video + "_*.mp4")); sha = hashlib.sha256(mp4.read_bytes()).hexdigest(); e = next((x for x in L if x["video"] == a.video and x["sha256"] == sha), None)
prior = [x for x in L if x.get("youtube_id") and (x["sha256"] == sha or x["video"] == a.video)]
if a.cmd == "check":
    if prior: raise SystemExit(f"STOP: {a.video} is already on YouTube as {prior[0]['url']}")
    qa = json.loads((CH.parents[1] / f"reports/qa_{a.video}.json").read_text())
    if not (qa["passed"] and qa["sha256"] == sha): raise SystemExit("STOP: this exact file has not passed QA")
    print("OK to upload as PRIVATE:", mp4.name); raise SystemExit
if not e: e = dict(video=a.video, file=mp4.name, sha256=sha, state="prepared", attempts=[]); L.append(e)
if a.cmd == "attempt": e["attempts"].append(dict(at=now, error=a.error)); e["state"] = "not uploaded"
if a.cmd == "uploaded":
    if prior: raise SystemExit("STOP: duplicate")
    if not re.fullmatch(r"[\w-]{11}", a.id or ""): raise SystemExit("A real 11-character YouTube ID is required")
    e.update(state="uploaded", youtube_id=a.id, url="https://youtube.com/shorts/" + a.id, privacy=a.privacy, uploaded_at=now)
if a.cmd == "verified": e.update(verified_at=now, privacy=a.privacy, processing=a.status)
F.parent.mkdir(exist_ok=True); F.write_text(json.dumps(L, indent=1)); print(a.video, e["state"])
