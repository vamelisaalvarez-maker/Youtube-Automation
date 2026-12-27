#!/usr/bin/env python3
"""Writes every document that belongs to a finished Short: storyboard, metadata, fact check and license record, caption file. package.py S01 [...]"""
import csv, json, re, shutil, sys
from pathlib import Path
from catalog import V, SRC
R = Path(__file__).resolve().parent.parent; S = json.loads((R / "scripts/batch1.json").read_text()); F = json.loads((R / "research/fact_values.json").read_text())
CAL = {r["id"]: r for r in csv.DictReader(open(R / "content-calendar/30_day_calendar.csv"))}; shown = lambda t: re.sub(r"\{([^|]+)\|[^}]+\}", r"\1", t); ts = lambda x: f"{int(x // 60)}:{x % 60:04.1f}"
def main(i):
    v, vo = V[i], json.loads((R / f"voiceovers/{i}.json").read_text()); cues = json.loads((R / f"music-and-sound-effects/{i}_cues.json").read_text()); title = S[i]["title"]; d = R / "final-videos" / f"{i}-{v['slug']}"; d.mkdir(parents=True, exist_ok=True); cal = CAL[i]; dur = vo["duration"]
    cuts = [*cues["cuts"], dur]; shots = [s.split("|") for s in v["shots"]]; L = vo["lines"]
    # a shot can span several cuts: spread the written shots over the cut list by nearest count
    n = len(cuts) - 1; k = len(shots); edges = [cuts[round(j * n / k)] for j in range(k)] + [dur] if k != n else cuts
    rows = [];
    for (vis, cam, txt), a, b in zip(shots, edges, edges[1:]):
        say = " ".join(l["text"] for l in L if a - .05 <= (l["start"] + min(l["end"], l["start"] + .6)) / 2 < b - .05); fx = ", ".join(dict.fromkeys(x["k"] for x in cues["sfx"] if a <= x["t"] < b)) or "none"; rows.append(f"| {ts(a)} to {ts(b)} | {say or '(continues)'} | {vis} | {cam} | {txt} | {fx} |")
    script = f"""# {i}: {title}

| | |
|---|---|
| Topic | {v['kw'][0]} |
| Target viewer | {v['audience']} |
| Pillar and series | {v['pillar']}, "{v['series']}" |
| Hook type | {v['hook']} |
| Runtime | {dur:.1f} s |
| Payoff | {v['take']} |
| Call to action | None spoken. The last shot returns to the first so the Short loops. The pinned comment asks the question. |

## Narration

{chr(10).join('- ' + ts(l['start']) + '  ' + l['text'] for l in L)}

## Storyboard

Times are the real cuts in the finished video. When one described shot spans several cuts the time covers all of them.

| Time | Narration | Picture | Camera | On-screen text | Sound effects |
|---|---|---|---|---|---|
{chr(10).join(rows)}

## Direction

- **Voice:** {v['voice']}
- **Music:** {v['music_note']}. Original, drops about 7 dB under speech.
- **Captions:** two to four words at a time, current word in orange, always in the same place.
- **Transitions:** hard cuts and continuous camera moves, each cut with a quiet whoosh.
- **Generate the picture:** `automation/engine/scenes/{i}.js` is the full instruction for every shot. Nothing is prompted, so a re-render gives the same video.
"""
    (R / f"storyboards/{i}.md").write_text(script); (d / "script_and_storyboard.md").write_text(script)
    credits = v["credit"]; desc = v["desc"] + "\n\nSources:\n" + "\n".join("- " + SRC[s] for s in v["src"]) + ("\n\nImage credits:\n" + "\n".join("- " + c for c in credits) if credits else "") + "\n\n3D scenes, music and sound are made for this channel. The narrator is a synthetic voice.\n\n" + " ".join(v["tags"])
    meta = dict(id=i, title=title, alternate_titles=v["alts"], description=desc, hashtags=v["tags"], search_keywords=v["kw"], pinned_comment=v["pin"], cover_image="cover.jpg", caption_file=f"{i}.srt", playlist=v["series"], recommended_publish=dict(date=cal["date"], time=cal["publish_time"], day=int(cal["day"])), category="Education (27)", language="en", made_for_kids=False, made_for_kids_reason="Made for a general audience of teens and adults. Not directed at children.", ai_use=dict(studio_setting="No", reason="Animated 3D scenes that nobody would take for real footage. The voice is synthetic but does not imitate a real person. YouTube asks for the label only for realistic AI content.", voluntary_note="The description says the narrator is synthetic."), privacy="private", monetization_note=v["money"], approval="PENDING")
    assert len(title) <= 100 and len(desc) < 5000 and "<" not in desc; (d / "metadata.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False)); (R / f"publishing-metadata/{i}.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False))
    (d / "PUBLISH_ME.md").write_text(f"""# Upload sheet for {i}

Copy these into YouTube Studio. Upload as **Private** first.

**Title**

{title}

**Other titles to test**

{chr(10).join('- ' + a for a in v['alts'])}

**Description**

```text
{desc}
```

**Pinned comment**

{v['pin']}

| Setting | Value |
|---|---|
| File | {i}-{v['slug']}.mp4 |
| Captions | {i}.srt (English) |
| Playlist | {v['series']} |
| Made for kids | No |
| AI use | No (see metadata.json for why) |
| Category | Education |
| Suggested date | {cal['date']} {cal['publish_time']} |
""")
    fx = [x for x in F if x.get("id", x.get("video")) == i] if isinstance(F, list) else F.get(i, []); body = "\n".join(f"- {x}" if isinstance(x, str) else "- " + ", ".join(f"{a}: {b}" for a, b in x.items()) for x in (fx if isinstance(fx, list) else [f"{a}: {float(b):,.4g}" for a, b in fx.items()]))
    (d / "facts_and_licenses.md").write_text(f"""# Facts and licenses for {i}

## Numbers checked

{body}

Recompute with `python3 automation/facts.py`.

## Sources

{chr(10).join('- ' + SRC[s] for s in v['src'])}

## Licenses

| Part | Origin | License |
|---|---|---|
| 3D scenes and animation | Written for this video, rendered with three.js | Own work, three.js is MIT |
| Voice | Kokoro-82M, voice af_heart, run locally | Apache 2.0, commercial use allowed |
| Music and sound effects | Synthesized by `automation/sound.py` | Own work, no samples |
| Font | Archivo | SIL Open Font License |
| Surface textures and skies | Poly Haven, own procedural textures | CC0 |
{chr(10).join('| Planet maps | ' + c + ' | Credit is in the description, keep it |' for c in credits)}
""")
    shutil.copy(R / f"captions/{i}.srt", d / f"{i}.srt")
    if (d / "cover.jpg").exists(): shutil.copy(d / "cover.jpg", R / f"thumbnails/{i}.jpg")
    print(i, "packaged", len(shots), "shots", n, "cuts")
(R / "thumbnails").mkdir(exist_ok=True); (R / "publishing-metadata").mkdir(exist_ok=True)
for a in sys.argv[1:]: main(a)
