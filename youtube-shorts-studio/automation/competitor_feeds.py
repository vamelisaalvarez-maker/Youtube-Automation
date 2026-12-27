#!/usr/bin/env python3
"""Measure channels with YouTube's public RSS feeds (no key, no login).

Each channel has a Shorts-only feed holding its latest 15 Shorts with view counts.
Usage: competitor_feeds.py [watchlist.csv] -> research/competitor_snapshot.csv
The handle is resolved to a channel ID once and cached. Keep the list short and run it weekly.
"""
import csv, datetime as dt, html, json, re, statistics as st, sys, time, urllib.request
from pathlib import Path
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "research/channel_ids.json"
NS = {"a": "http://www.w3.org/2005/Atom", "m": "http://search.yahoo.com/mrss/"}


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept-Language": "en"})
    return urllib.request.urlopen(req, timeout=25).read().decode("utf-8", "replace")


def resolve(handle, cache):
    if handle not in cache:
        page = get(f"https://www.youtube.com/@{handle}")
        cid = re.search(r'"externalId":"(UC[\w-]{22})"', page)
        subs = re.search(r'"content":"([\d.,]+[KMB]?) subscribers"', page) or re.search(r'([\d.,]+[KMB]?) subscribers', page)
        cache[handle] = {"id": cid and cid[1], "subs": subs and subs[1], "read": dt.date.today().isoformat()}
        time.sleep(1.5)
    return cache[handle]


def shorts(cid):
    root = ET.fromstring(get(f"https://www.youtube.com/feeds/videos.xml?playlist_id=UUSH{cid[2:]}"))
    now = dt.datetime.now(dt.timezone.utc)
    for e in root.findall("a:entry", NS):
        stat = e.find(".//m:statistics", NS)
        when = dt.datetime.fromisoformat(e.find("a:published", NS).text)
        yield html.unescape(e.find("a:title", NS).text), int(stat.get("views")) if stat is not None else 0, (now - when).days


def main():
    watch = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "research/watchlist.csv"
    cache = json.loads(CACHE.read_text()) if CACHE.exists() else {}
    rows = []
    for w in csv.DictReader(watch.open()):
        row = {"niche": w["niche"], "handle": w["handle"]}
        try:
            c = resolve(w["handle"], cache)
            v = list(shorts(c["id"]))
            top = max(v, key=lambda x: x[1])
            span = max(x[2] for x in v) or 1
            row |= {"subscribers": c["subs"], "shorts_seen": len(v), "median_views": int(st.median(x[1] for x in v)),
                    "days_covered": span, "top_views": top[1], "top_title": top[0], "status": "measured"}
        except Exception as e:  # recorded, never guessed
            row["status"] = f"not measured: {type(e).__name__} {str(e)[:60]}"
        rows.append(row); print(row, flush=True); time.sleep(0.6)
    CACHE.write_text(json.dumps(cache, indent=1))
    out = ROOT / "research/competitor_snapshot.csv"
    f = ["niche", "handle", "subscribers", "shorts_seen", "median_views", "days_covered", "top_views", "top_title", "status", "measured_on"]
    with out.open("w", newline="") as fh:
        wr = csv.DictWriter(fh, f); wr.writeheader()
        for r in rows: wr.writerow({**r, "measured_on": dt.date.today().isoformat()})


if __name__ == "__main__":
    main()
