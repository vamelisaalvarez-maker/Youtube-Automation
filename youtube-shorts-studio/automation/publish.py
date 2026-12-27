#!/usr/bin/env python3
"""Approval gate and private YouTube upload. Nothing here can make a video public.
  publish.py status
  publish.py approve S01 --by "Your name"     records your approval of the exact file (by its fingerprint)
  publish.py reject S01 --by "Your name" --why "text"
  publish.py upload S01                       uploads as PRIVATE. Needs approval, a passed QA report and YouTube credentials
Credentials come only from the environment: YT_CLIENT_ID, YT_CLIENT_SECRET, YT_REFRESH_TOKEN. See documentation/SETUP.md."""
import datetime as dt, hashlib, json, os, sys, urllib.error, urllib.parse, urllib.request
from pathlib import Path
from catalog import V
R = Path(__file__).resolve().parent.parent; A = R / "automation/approvals.json"; LOG = R / "automation/logs/publish.jsonl"
now = lambda: dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
folder = lambda i: R / "final-videos" / f"{i}-{V[i]['slug']}"
mp4 = lambda i: folder(i) / f"{i}-{V[i]['slug']}.mp4"
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
load = lambda: json.loads(A.read_text()) if A.exists() else {}
def log(**k): LOG.parent.mkdir(exist_ok=True); LOG.open("a").write(json.dumps(dict(at=now(), **k)) + "\n")
def gate(i):
    a = load().get(i); q = folder(i) / "qa_report.json"
    if not mp4(i).exists(): return "video file is missing"
    if not q.exists() or not json.loads(q.read_text())["passed"]: return "quality checks have not passed"
    if not a or a["decision"] != "approved": return "you have not approved it"
    if a["sha256"] != sha(mp4(i)): return "the file changed after you approved it"
def http(url, data, headers, method="POST"):
    try: r = urllib.request.urlopen(urllib.request.Request(url, data, headers, method=method), timeout=600); return r.headers, r.read()
    except urllib.error.HTTPError as e: raise SystemExit(f"YouTube answered {e.code}: {e.read().decode()[:400]}")
def upload(i):
    why = gate(i)
    if why: log(id=i, step="upload", ok=False, why=why); raise SystemExit(f"{i} not uploaded: {why}")
    if load()[i].get("video_id"): raise SystemExit(f"{i} is already uploaded as {load()[i]['video_id']}")
    miss = [k for k in ("YT_CLIENT_ID", "YT_CLIENT_SECRET", "YT_REFRESH_TOKEN") if not os.environ.get(k)]
    if miss: log(id=i, step="upload", ok=False, why="no credentials"); raise SystemExit("Not connected to YouTube. Missing: " + ", ".join(miss) + ". See documentation/SETUP.md")
    tok = json.loads(http("https://oauth2.googleapis.com/token", urllib.parse.urlencode(dict(client_id=os.environ["YT_CLIENT_ID"], client_secret=os.environ["YT_CLIENT_SECRET"], refresh_token=os.environ["YT_REFRESH_TOKEN"], grant_type="refresh_token")).encode(), {})[1])["access_token"]
    m = json.loads((folder(i) / "metadata.json").read_text()); body = json.dumps(dict(snippet=dict(title=m["title"], description=m["description"], tags=m["search_keywords"], categoryId="27", defaultLanguage="en"), status=dict(privacyStatus="private", selfDeclaredMadeForKids=False, containsSyntheticMedia=False))).encode(); H = {"Authorization": "Bearer " + tok}
    h, _ = http("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", body, {**H, "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": "video/mp4", "X-Upload-Content-Length": str(mp4(i).stat().st_size)})
    v = json.loads(http(h["Location"], mp4(i).read_bytes(), {**H, "Content-Type": "video/mp4"}, "PUT")[1])["id"]; a = load(); a[i].update(video_id=v, uploaded_at=now(), privacy="private"); A.write_text(json.dumps(a, indent=1)); log(id=i, step="upload", ok=True, video_id=v, privacy="private")
    b = "scalebar-boundary"; part = f'--{b}\r\nContent-Type: application/json\r\n\r\n{json.dumps(dict(snippet=dict(videoId=v, language="en", name="English")))}\r\n--{b}\r\nContent-Type: application/octet-stream\r\n\r\n'.encode() + (folder(i) / f"{i}.srt").read_bytes() + f"\r\n--{b}--".encode()
    http("https://www.googleapis.com/upload/youtube/v3/captions?uploadType=multipart&part=snippet", part, {**H, "Content-Type": f"multipart/related; boundary={b}"}); log(id=i, step="captions", ok=True); print(f"{i} uploaded as PRIVATE: https://studio.youtube.com/video/{v}/edit")
def main(a):
    opt = lambda n: a[a.index(n) + 1] if n in a and a.index(n) + 1 < len(a) else None
    if not a or a[0] == "status": [print(i, "|", gate(i) or "ready to upload", "|", (load().get(i) or {}).get("video_id", "not uploaded")) for i in V]; return
    c, i = a[0], a[1] if len(a) > 1 else ""
    if i not in V: raise SystemExit("unknown video id: " + i)
    if c in ("approve", "reject"):
        if not opt("--by"): raise SystemExit("add --by with the name of the person deciding")
        if c == "reject" and not opt("--why"): raise SystemExit("add --why")
        d = load(); d[i] = dict(d.get(i, {}), decision="approved" if c == "approve" else "rejected", by=opt("--by"), at=now(), sha256=sha(mp4(i)), why=opt("--why")); A.write_text(json.dumps(d, indent=1)); log(id=i, step=c, ok=True, by=opt("--by")); print(i, d[i]["decision"])
    elif c == "upload": upload(i)
    else: raise SystemExit(__doc__)
if __name__ == "__main__": main(sys.argv[1:])
