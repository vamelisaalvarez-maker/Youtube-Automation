#!/usr/bin/env python3
"""Channel workspace helper. Python 3.9+, no installs, no network, no accounts.

  python3 tools/studio.py status              what exists for each video, and what is missing
  python3 tools/studio.py check               structure, script timing, SEO limits, calendar, approvals
  python3 tools/studio.py new S04 "Title"     scaffold a script and checklist from the templates
  python3 tools/studio.py script L01          read-aloud narration + shot timing from the script
  python3 tools/studio.py captions L01        draft .srt (timing is estimated until you re-time it)
  python3 tools/studio.py metadata L01        one paste-ready file: title, description, tags, comment
  python3 tools/studio.py calendar            what is due next
  python3 tools/studio.py calendar L01 Recorded     change a production status
  python3 tools/studio.py import FILE.csv --start 2027-01-11 --end 2027-01-17
                                              load a YouTube Studio "Table data.csv" export
  python3 tools/studio.py weekly              write this week's report from the tracker
  python3 tools/studio.py forecast            recalculate the revenue scenarios
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WPM = {"L": 145, "S": 160}
STATUSES = ["Concept", "Script draft", "Recorded", "Edited", "Approved", "Scheduled", "Published"]
NEEDS_APPROVAL = {"Approved", "Scheduled", "Published"}
CALENDAR = ["ID", "Publishing date", "Title", "Format", "Target audience", "Main topic", "Opening hook", "Objective", "CTA",
            "Monetization opportunity", "Production status", "Research status"]
TRACKER = ["Period start", "Period end", "ID", "Title", "Source", "Views", "Impressions", "CTR %", "Avg view duration (s)",
           "Avg viewed %", "Watch time (h)", "Subscribers gained", "Returning viewers", "Top traffic source", "Revenue",
           "RPM", "Affiliate clicks", "Product visits", "Product sales", "Notes"]
MEASURED = "measured"
STUDIO = {  # YouTube Studio column heading -> tracker column
    "video title": "Title", "views": "Views", "impressions": "Impressions", "impressions click-through rate (%)": "CTR %",
    "average view duration": "Avg view duration (s)", "average percentage viewed (%)": "Avg viewed %",
    "watch time (hours)": "Watch time (h)", "subscribers": "Subscribers gained", "subscribers gained": "Subscribers gained",
    "returning viewers": "Returning viewers", "rpm (usd)": "RPM", "rpm": "RPM",
}


class Problem(Exception):
    pass


def read(path):
    return path.read_text(encoding="utf-8")


def rows(path):
    with path.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def write_rows(path, fields, data):
    with path.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fields, lineterminator="\n")
        w.writeheader()
        w.writerows(data)


def find(folder, vid, suffix=".md", required=True):
    hits = sorted((ROOT / folder).glob(f"{vid}[-_.]*{suffix}"))
    if hits:
        return hits[0]
    if required:
        raise Problem(f"No {folder}/{vid}-*{suffix} yet.")
    return None


def script_path(vid, required=True):
    if not re.fullmatch(r"[LS]\d{2,}", vid):
        raise Problem(f"'{vid}' is not a video ID. Long-form is L01, L02… and Shorts are S01, S02…")
    return find("scripts/long_form" if vid[0] == "L" else "scripts/shorts", vid, required=required)


def sections(text):
    """Script format: '## Section name', then '> ' lines are narration and everything else is direction."""
    out, now = [], None
    for line in text.splitlines():
        if line.startswith("## "):
            now = {"name": line[3:].strip(), "narration": [], "time": None}
            out.append(now)
        elif now is not None and line.startswith(">"):
            now["narration"].append(line.lstrip("> ").strip())
        elif now is not None and (m := re.match(r"Time: (\d+):(\d\d) to (\d+):(\d\d)", line)):
            a, b, c, d = map(int, m.groups())
            now["time"] = (a * 60 + b, c * 60 + d)
    for s in out:
        s["narration"] = [p.strip() for p in "\n".join(s["narration"]).split("\n\n") if p.strip()]
        s["narration"] = [re.sub(r"\s+", " ", p) for p in s["narration"]]
    return [s for s in out if s["narration"]]


def words(s):
    return len(re.findall(r"[\w$%][\w$%,.'’-]*", s))


def clock(sec, srt=False):
    if srt:
        ms = round(sec * 1000)
        return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}"
    return f"{int(sec) // 60}:{int(sec) % 60:02}"


def timed(vid):
    parts = sections(read(script_path(vid)))
    t = 0.0
    for s in parts:
        # spoken time, plus a pause of 0.6 s after each paragraph
        s["start"] = t
        t += sum(words(p) for p in s["narration"]) / WPM[vid[0]] * 60 + 0.6 * len(s["narration"])
        s["end"] = t
    return parts


def cmd_script(a):
    out = [f"{a.id}: read-aloud script. Edit the source in scripts/, not this file.", ""]
    for s in timed(a.id):
        out += [f"[{clock(s['start'])}] {s['name']}", "", *[p + "\n" for p in s["narration"]]]
    path = ROOT / f"production/voiceovers/{a.id}-voiceover.txt"
    path.write_text("\n".join(out), encoding="utf-8")
    print(f"Wrote {path.relative_to(ROOT)}. Estimated length {clock(timed(a.id)[-1]['end'])} at {WPM[a.id[0]]} words a minute.")


def cues(text, size):
    line, out = "", []
    for w in text.split():
        if line and (len(line) + len(w) + 1 > size or re.search(r"[.?!]$", line)):
            out.append(line)
            line = w
        else:
            line = f"{line} {w}".strip()
    return out + [line] if line else out


def cmd_captions(a):
    size, n, out = (84 if a.id[0] == "L" else 28), 0, []
    for s in timed(a.id):
        t = s["start"]
        for p in s["narration"]:
            for c in cues(p, size):
                d = words(c) / WPM[a.id[0]] * 60
                n += 1
                shown = c
                if len(c) > 42:
                    cut = c.rfind(" ", 0, len(c) // 2 + 6)
                    shown = c[:cut] + "\n" + c[cut + 1:]
                out.append(f"{n}\n{clock(t, True)} --> {clock(t + max(d, 0.4), True)}\n{shown}\n")
                t += max(d, 0.4)
            t += 0.6
    path = ROOT / f"production/voiceovers/{a.id}-captions-DRAFT.srt"
    path.write_text("\n".join(out), encoding="utf-8")
    print(f"Wrote {path.relative_to(ROOT)} ({n} captions). Timing is estimated. Re-time it against your recording before upload.")


def block(text, heading):
    m = re.search(rf"^## {re.escape(heading)}\s*\n(.*?)(?=^## |\Z)", text, re.M | re.S)
    return m[1].strip() if m else ""


def seo(vid):
    titles, desc = read(find("seo/titles", vid)), read(find("seo/descriptions", vid))
    return {"title": block(titles, "Recommended title"), "description": block(desc, "Description"), "tags": block(desc, "Tags"),
            "pinned": block(desc, "Pinned comment"), "end": block(desc, "End screen"), "ai": block(desc, "AI and altered content answer"),
            "promo": block(desc, "Paid promotion answer")}


def seo_problems(vid):
    s, out = seo(vid), []
    for k, name in (("title", "recommended title"), ("description", "description"), ("tags", "tags"), ("ai", "AI disclosure answer"), ("promo", "paid promotion answer")):
        if not s[k]:
            out.append(f"{vid}: no {name}")
    if len(s["title"]) > 100:
        out.append(f"{vid}: title is {len(s['title'])} characters (YouTube's limit is 100)")
    if len(s["description"]) > 5000:
        out.append(f"{vid}: description is over 5,000 characters")
    if len(s["tags"]) > 500:
        out.append(f"{vid}: tags are over 500 characters")
    if re.search(r"[<>]", s["title"] + s["description"]):
        out.append(f"{vid}: YouTube does not accept < or > in titles or descriptions")
    chapters = re.findall(r"^(\d+):(\d\d) ", s["description"], re.M)
    if vid[0] == "L":
        t = [int(a) * 60 + int(b) for a, b in chapters]
        if len(t) < 3 or t[0] != 0 or any(b - a < 10 for a, b in zip(t, t[1:])):
            out.append(f"{vid}: chapters need at least 3 entries, starting at 0:00, each 10 seconds or longer")
    return out


def placeholders(text):
    return sorted(set(re.findall(r"\[(?:YOUR|ADD|TODO)[^\]]*\]", text)))


def cmd_metadata(a):
    bad = seo_problems(a.id)
    if bad:
        raise Problem("\n".join(bad))
    s = seo(a.id)
    todo = placeholders(s["description"] + s["pinned"])
    text = "\n\n".join(f"=== {k} ===\n{v}" for k, v in (
        ("TITLE", s["title"]), ("DESCRIPTION", s["description"]), ("TAGS", s["tags"]), ("PINNED COMMENT", s["pinned"]),
        ("END SCREEN", s["end"]), ("AI AND ALTERED CONTENT", s["ai"]), ("PAID PROMOTION", s["promo"]))) + "\n"
    path = ROOT / f"seo/{a.id}-paste-ready.txt"
    path.write_text(text, encoding="utf-8")
    print(f"Wrote {path.relative_to(ROOT)}.", f"Still to fill in: {', '.join(todo)}" if todo else "")


def approval_gaps(vid):
    path = find("seo/publishing_checklists", vid, required=False)
    if not path:
        return ["no publishing checklist"]
    text = read(path)
    gate = block(text, "Must be true before approval")
    if not gate:
        return ["the checklist has no 'Must be true before approval' section"]
    gaps = [f"not ticked: {x}" for x in re.findall(r"^- \[ \] (.+)$", gate, re.M)]
    if not re.search(r"^- \[[xX]\] ", gate, re.M) and not gaps:
        gaps.append("no checks listed")
    for field in ("Approved by", "Approved on"):
        if not re.search(rf"^{field}:[ \t]*\S", text, re.M):
            gaps.append(f"'{field}' is empty")
    return gaps


def cmd_calendar(a):
    path = ROOT / "CONTENT_CALENDAR.csv"
    data = rows(path)
    if not a.id:
        today = date.today().isoformat()
        due = [r for r in data if r["Production status"] != "Published" and r["Publishing date"] >= today]
        late = [r for r in data if r["Production status"] != "Published" and r["Publishing date"] < today]
        for label, group in (("Past its date", late), ("Coming up", due[:7])):
            if group:
                print(label)
                for r in group:
                    print(f"  {r['Publishing date']}  {r['ID']:<4} {r['Production status']:<13} {r['Title']}")
        return
    row = next((r for r in data if r["ID"] == a.id), None)
    if not row:
        raise Problem(f"{a.id} is not in the calendar.")
    if a.status not in STATUSES:
        raise Problem("Status must be one of: " + ", ".join(STATUSES))
    if a.status in NEEDS_APPROVAL and a.id[0] in "LS":
        gaps = approval_gaps(a.id)
        if gaps:
            raise Problem(f"{a.id} cannot be marked {a.status} yet:\n" + "\n".join("  - " + g for g in gaps))
    row["Production status"] = a.status
    write_rows(path, CALENDAR, data)
    print(f"{a.id} is now {a.status}.")


def cmd_new(a):
    if script_path(a.id, required=False):
        raise Problem(f"{a.id} already has a script. Nothing was changed.")
    slug = re.sub(r"[^a-z0-9]+", "-", a.title.lower()).strip("-")[:50]
    long = a.id[0] == "L"
    for src, dst in ((("video_script_template" if long else "shorts_template"), f"scripts/{'long_form' if long else 'shorts'}/{a.id}-{slug}.md"),
                     ("video_production_checklist", f"seo/publishing_checklists/{a.id}-checklist.md")):
        path = ROOT / dst
        if path.exists():
            print(f"Kept existing {dst}")
            continue
        path.write_text(read(ROOT / f"templates/{src}.md").replace("{{ID}}", a.id).replace("{{TITLE}}", a.title), encoding="utf-8")
        print("Created", dst)


def number(v):
    v = (v or "").strip().replace(",", "").rstrip("%")
    try:
        return float(v)
    except ValueError:
        return None


def seconds(v):
    if re.fullmatch(r"\d+(:\d\d){1,2}", v or ""):
        n = 0
        for p in v.split(":"):
            n = n * 60 + int(p)
        return str(n)
    return v


def cmd_import(a):
    try:
        start, end = date.fromisoformat(a.start), date.fromisoformat(a.end)
    except ValueError:
        raise Problem("Dates look like 2027-01-11.") from None
    if end < start:
        raise Problem("The end date is before the start date.")
    src = rows(Path(a.file))
    if not src:
        raise Problem("That file has no rows.")
    heads = {h: h.strip().lower() for h in src[0] if h}
    used = {h: STUDIO[low] for h, low in heads.items() if low in STUDIO}
    used.update({h: "Revenue" for h, low in heads.items() if re.match(r"(your )?estimated revenue", low)})
    if "Title" not in used.values() or "Views" not in used.values():
        raise Problem("This does not look like a YouTube Studio export: it needs 'Video title' and 'Views' columns.")
    ids = {r["Title"].strip().lower(): r["ID"] for r in rows(ROOT / "CONTENT_CALENDAR.csv")}
    path = ROOT / "analytics/performance_tracker.csv"
    data = rows(path)
    old = {(r["Period start"], r["Period end"], r["Title"]): r for r in data}
    count = 0
    for r in src:
        new = {"Period start": a.start, "Period end": a.end, "Source": MEASURED}
        for h, col in used.items():
            new[col] = seconds(r[h]) if col.startswith("Avg view duration") else (r[h] or "").strip()
        if not new["Title"]:
            continue  # the export's "Total" row has no title
        new["ID"] = ids.get(new["Title"].lower(), "")
        # keep what you typed by hand (clicks, sales, notes) when the same week is loaded again
        prior = old.get((a.start, a.end, new["Title"]))
        if prior:
            prior.update({k: v for k, v in new.items() if v != ""})
        else:
            data.append({**dict.fromkeys(TRACKER, ""), **new})
        count += 1
    write_rows(path, TRACKER, data)
    print(f"Loaded {count} videos for {a.start} to {a.end}.")
    skipped = [h for h in heads if h not in used]
    if skipped:
        print("Columns not used:", ", ".join(skipped))


def total(data, col):
    vals = [n for r in data if (n := number(r[col])) is not None]
    return sum(vals) if vals else None


def show(v, digits=0):
    return "no data" if v is None else f"{v:,.{digits}f}"


def cmd_weekly(a):
    data = [r for r in rows(ROOT / "analytics/performance_tracker.csv") if r["Source"] == MEASURED]
    periods = sorted({(r["Period start"], r["Period end"]) for r in data})
    if not periods:
        print("No measured data yet, so there is nothing to report. Load a YouTube Studio export with 'import' first.")
        return
    start, end = periods[-1]
    now = [r for r in data if (r["Period start"], r["Period end"]) == periods[-1]]
    prev = [r for r in data if len(periods) > 1 and (r["Period start"], r["Period end"]) == periods[-2]]
    out = [f"# Weekly report: {start} to {end}", "", "Every figure here is measured (from your YouTube Studio export, or typed in by you). Nothing is estimated.", "",
           "| Measure | This period | Previous period |", "|---|---|---|"]
    for col, d in (("Views", 0), ("Impressions", 0), ("Watch time (h)", 1), ("Subscribers gained", 0), ("Returning viewers", 0),
                   ("Affiliate clicks", 0), ("Product visits", 0), ("Product sales", 0), ("Revenue", 2)):
        name = "Returning viewers (added across videos, so one person can count twice)" if col == "Returning viewers" else col
        out.append(f"| {name} | {show(total(now, col), d)} | {show(total(prev, col), d)} |")
    out += ["", "## Each video", "", "| ID | Title | Views | CTR % | Viewed % | Subs per 1,000 views | Product sales |", "|---|---|---|---|---|---|---|"]
    for r in sorted(now, key=lambda r: -(number(r["Views"]) or 0)):
        v, s = number(r["Views"]), number(r["Subscribers gained"])
        rate = s / v * 1000 if v and s is not None else None
        title = r["Title"].replace("|", "/")
        out.append(f"| {r['ID'] or '?'} | {title} | {show(v)} | {r['CTR %'] or 'no data'} | {r['Avg viewed %'] or 'no data'} | {show(rate, 1)} | {r['Product sales'] or 'no data'} |")
    out += ["", "## Where to look", ""]
    notes = []
    ctrs = sorted(n for r in now if (n := number(r["CTR %"])) is not None and (number(r["Impressions"]) or 0) >= 500)
    mid = ctrs[len(ctrs) // 2] if len(ctrs) >= 3 else None
    for r in now:
        views, impr, ctr, kept = (number(r[c]) for c in ("Views", "Impressions", "CTR %", "Avg viewed %"))
        name = r["ID"] or r["Title"]
        if views is not None and views < 100:
            notes.append(f"- {name}: only {views:.0f} views. Too few to judge. Change nothing yet.")
            continue
        if mid and ctr is not None and (impr or 0) >= 500 and ctr < mid * 0.7:
            notes.append(f"- {name}: people are shown it but click less than on your other videos ({ctr:g}% against a middle value of {mid:g}%). Try another title or thumbnail concept.")
        if kept is not None and kept < 30 and not name.startswith("S"):
            notes.append(f"- {name}: viewers watch {kept:g}% on average. Open the retention graph and find the first steep drop.")
    out += notes or ["- Nothing stands out by the simple rules this tool uses."]
    out += ["", "## Your review (fill in)", ""] + [f"- {q}\n  - " for q in (
        "Is this reaching people with uneven income? (check traffic sources and comments)", "Where do viewers leave, and what is on screen then?",
        "Which topic brought comments, saves or subscribers?", "Which topic brought template copies, clicks or sales?", "What did viewers ask for next?",
        "What will I improve, repeat or stop? (one thing)")]
    path = ROOT / f"analytics/weekly_reports/{end}.md"
    if path.exists() and not a.force:
        raise Problem(f"{path.relative_to(ROOT)} already exists and may hold your notes. Add --force to replace it.")
    path.write_text("\n".join(out) + "\n", encoding="utf-8")
    print("Wrote", path.relative_to(ROOT))


def scenario(s):
    ads = s["monetized_views"] / 1000 * s["rpm"]
    aff = s["qualified_clicks"] * s["affiliate_conversion"] * s["commission"]
    sales = s["qualified_visitors"] * s["product_conversion"]
    prod = sales * s["price"]
    fees = sales * (s["price"] * s["platform_fee_rate"] + s["platform_fee_fixed"])
    out = {"Ads": ads, "Affiliate": aff, "Digital products": prod, "Sponsorship": s["sponsorship"], "Services": s["services"]}
    income = sum(out.values())
    return {**out, "Total income": income, "Selling fees": 0 - fees, "Production, software and running costs": -s["costs"], "Left over, before tax": income - fees - s["costs"]}


def cmd_forecast(a):
    d = json.loads(read(ROOT / "monetization/scenarios.json"))
    names = list(d["scenarios"])
    res = {n: scenario(d["scenarios"][n]) for n in names}
    out = ["| First 12 months, US dollars | " + " | ".join(names) + " |", "|---|" + "---:|" * len(names)]
    out += [f"| {k} | " + " | ".join(f"{res[n][k]:,.0f}" for n in names) + " |" for k in res[names[0]]]
    table = "\n".join(out)
    path = ROOT / "monetization/revenue_model.md"
    text = read(path)
    new = re.sub(r"(<!-- forecast -->\n).*?(\n<!-- /forecast -->)", lambda m: m[1] + table + m[2], text, flags=re.S)
    path.write_text(new, encoding="utf-8")
    print(table + "\n\nThese are assumptions, not predictions. Updated monetization/revenue_model.md")


def problems():
    out = []
    data = rows(ROOT / "CONTENT_CALENDAR.csv")
    if not data or list(data[0]) != CALENDAR:
        return ["CONTENT_CALENDAR.csv: columns are missing or renamed"]
    seen, last = set(), ""
    for r in data:
        i = r["ID"]
        if i in seen:
            out.append(f"calendar: {i} appears twice")
        seen.add(i)
        try:
            date.fromisoformat(r["Publishing date"])
        except ValueError:
            out.append(f"calendar: {i} has a bad date")
        if r["Publishing date"] < last:
            out.append(f"calendar: {i} is out of date order")
        last = r["Publishing date"]
        if r["Production status"] not in STATUSES:
            out.append(f"calendar: {i} has an unknown status '{r['Production status']}'")
        out += [f"calendar: {i} has no {c}" for c in CALENDAR if not r[c]]
        if i[0] in "LS" and r["Production status"] != "Concept" and not script_path(i, required=False):
            out.append(f"calendar: {i} is {r['Production status']} but has no script")
        if i[0] in "LS" and r["Production status"] in NEEDS_APPROVAL and approval_gaps(i):
            out.append(f"calendar: {i} is {r['Production status']} but its review is not complete")
    if rows_header(ROOT / "analytics/performance_tracker.csv") != TRACKER:
        out.append("performance_tracker.csv: columns are missing or renamed")
    for path in sorted((ROOT / "scripts").glob("*/*.md")):
        vid = path.name.split("-")[0]
        parts = timed(vid)
        if not parts:
            out.append(f"{vid}: the script has no narration lines (they start with '> ')")
            continue
        for s in parts:
            if not s["time"]:
                out.append(f"{vid}: section '{s['name']}' has no 'Time: 0:00 to 0:20' line")
            elif abs(s["time"][0] - s["start"]) > 5 or abs(s["time"][1] - s["end"]) > 5:
                out.append(f"{vid}: section '{s['name']}' says {clock(s['time'][0])} to {clock(s['time'][1])}, but the words take {clock(s['start'])} to {clock(s['end'])}")
        if vid[0] == "S" and parts[-1]["end"] > 60:
            out.append(f"{vid}: {clock(parts[-1]['end'])} is longer than the one minute this channel aims for")
        if re.search(r"\{\{|TODO|lorem ipsum", read(path), re.I):
            out.append(f"{vid}: the script still has unfinished text")
        for folder in ("seo/titles", "seo/descriptions"):
            if not find(folder, vid, required=False):
                out.append(f"{vid}: nothing in {folder}")
        if find("seo/titles", vid, required=False) and find("seo/descriptions", vid, required=False):
            out += seo_problems(vid)
        if not find("seo/publishing_checklists", vid, required=False):
            out.append(f"{vid}: no publishing checklist")
    return out


def rows_header(path):
    with path.open(encoding="utf-8-sig", newline="") as f:
        return next(csv.reader(f), [])


def cmd_check(a):
    bad = problems()
    print("\n".join("- " + p for p in bad) if bad else "All files pass the checks.")
    waiting = [p.name.split("-")[0] for p in sorted((ROOT / "scripts").glob("*/*.md")) if approval_gaps(p.name.split("-")[0])]
    if waiting:
        print("Waiting for your review and approval:", ", ".join(waiting))
    if bad:
        sys.exit(1)


def cmd_status(a):
    kinds = [("script", None), ("voice text", "production/voiceovers"), ("storyboard", "production/storyboards"), ("thumbnail", "thumbnails/concepts"),
             ("titles", "seo/titles"), ("description", "seo/descriptions"), ("checklist", "seo/publishing_checklists")]
    for r in rows(ROOT / "CONTENT_CALENDAR.csv"):
        if r["ID"][0] not in "LS":
            continue
        missing = [n for n, f in kinds if not (script_path(r["ID"], False) if f is None else find(f, r["ID"], "", False))
                   and not (r["ID"][0] == "S" and n in ("storyboard", "thumbnail"))]
        print(f"{r['ID']}  {r['Production status']:<13} {r['Title']}" + (f"\n     missing: {', '.join(missing)}" if missing else ""))


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True, metavar="command")
    for n in ("status", "check", "forecast"):
        sub.add_parser(n)
    for n in ("script", "captions", "metadata"):
        sub.add_parser(n).add_argument("id")
    c = sub.add_parser("calendar")
    c.add_argument("id", nargs="?")
    c.add_argument("status", nargs="?")
    c = sub.add_parser("new")
    c.add_argument("id")
    c.add_argument("title")
    c = sub.add_parser("import")
    c.add_argument("file")
    c.add_argument("--start", required=True)
    c.add_argument("--end", required=True)
    sub.add_parser("weekly").add_argument("--force", action="store_true")
    a = p.parse_args(argv)
    try:
        if a.cmd == "calendar" and a.id and not a.status:
            raise Problem("Give the new status too, for example: calendar L01 Recorded")
        globals()["cmd_" + a.cmd](a)
    except (Problem, FileNotFoundError) as e:
        print(e, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
