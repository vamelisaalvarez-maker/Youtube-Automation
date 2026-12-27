#!/usr/bin/env python3
"""research/ideas.txt -> scored backlog CSV + the 30 day calendar.   backlog.py [--start 2027-01-04]
Scores are editorial estimates from 0 to 9, not measured data. Re-weight WEIGHTS once the channel has real analytics."""
import csv, datetime as dt, json, sys
from pathlib import Path
from catalog import V
R = Path(__file__).resolve().parent.parent
CRIT = ["relevance", "demand", "originality", "hook_strength", "retention", "shareability", "subscriber_conversion", "monetization", "feasibility"]
WEIGHTS = [1, 1.2, 1, 1.5, 1.5, 1.1, 1, .7, 1]; TITLES = json.loads((R / "scripts/batch1.json").read_text())
rows = []
for l in (R / "research/ideas.txt").read_text().splitlines():
    if not l or l[0] == "#": continue
    f = l.split("|"); assert len(f) == 11 and len(f[10]) == 9, l; s = [int(x) for x in f[10]]
    rows.append(dict(working_title=f[0], target_viewer=f[6], topic=f[1], viewer_benefit=f[3], hook=f[2], format=f[5], duration_s=int(f[7]), visual_concept=f[4], difficulty_1_5=int(f[8]), monetization_relevance=f[9], **dict(zip(CRIT, s)), opportunity_score=round(sum(a * b for a, b in zip(s, WEIGHTS)) / sum(WEIGHTS) / 9 * 100), status="idea: fact check before scripting"))
assert len({r["working_title"] for r in rows}) == len(rows) >= 100, len(rows)
rows.sort(key=lambda r: (-r["opportunity_score"], r["difficulty_1_5"])); [r.update(id=f"B{n:03d}") for n, r in enumerate(rows, 1)]
with open(R / "research/backlog.csv", "w", newline="") as h: w = csv.DictWriter(h, ["id", *[k for k in rows[0] if k != "id"]]); w.writeheader(); w.writerows(rows)
start = dt.date.fromisoformat(sys.argv[sys.argv.index("--start") + 1]) if "--start" in sys.argv else dt.date(2027, 1, 4)
done = ["S05", "S03", "S10", "S01", "S08", "S02", "S06", "S07", "S04", "S09"]; new, last = [], None; pool = [r for r in rows if r["difficulty_1_5"] <= 3]
while len(new) < 27:  # best next idea that does not repeat the previous format
    r = next(x for x in pool if x["format"] != last); pool.remove(r); new.append(r); last = r["format"]
plan = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, *range(8, 31)]; out = []; q = [("S", x) for x in done]; fresh = [("B", x) for x in new]; q = q[:8] + [fresh.pop(0)] + [q[8]] + [fresh.pop(0)] + [q[9]] + fresh
for n, (day, (k, x)) in enumerate(zip(plan, q)):
    d = start + dt.timedelta(day - 1); slot = "07:30 ET" if day <= 7 and plan[:n].count(day) == 0 else "17:30 ET"; b = dict(day=day, date=d.isoformat(), weekday=d.strftime("%a"), publish_time=slot)
    if k == "S": v = V[x]; b.update(id=x, topic=v["kw"][0], title=TITLES[x]["title"], pillar=v["pillar"], hook=v["hook"], duration_s=round(json.loads((R / f"voiceovers/{x}.json").read_text())["duration"]), production_status="rendered, waiting for your approval", audience=v["audience"], publishing_recommendation="Upload as private, check, then schedule", monetization_opportunity=v["money"])
    else: b.update(id=x["id"], topic=x["topic"], title=x["working_title"], pillar=x["format"], hook=x["hook"], duration_s=x["duration_s"], production_status="planned, not made", audience=x["target_viewer"], publishing_recommendation="Skip the slot rather than post a weak video", monetization_opportunity=x["monetization_relevance"])
    out.append(b)
with open(R / "content-calendar/30_day_calendar.csv", "w", newline="") as h: w = csv.DictWriter(h, out[0]); w.writeheader(); w.writerows(out)
print(len(rows), "ideas |", len(out), "slots |", sum(o["day"] <= 7 for o in out), "in week one |", "top:", [(r["opportunity_score"], r["working_title"]) for r in rows[:5]])
