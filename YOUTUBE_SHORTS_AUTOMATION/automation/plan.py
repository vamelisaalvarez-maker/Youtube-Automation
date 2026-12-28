"""Builds the ranked concept list and 30-day calendar from one table. Scores (1-5) are editorial judgement, not measured demand."""
import csv, datetime as dt
from pathlib import Path
CH = Path(__file__).resolve().parents[1] / "channels/channel_01_virtuverse"
K = ["interest", "hook_strength", "shareability", "replay", "originality", "feasibility", "relevance", "monetization"]
C = [l.split("|") for l in """The shop nobody could enter|Fable|Little Town|This shop had hundreds of visitors and not one customer.|44545554
The $300 million button|True story|True stories|One button cost this store $300 million a year.|55433554
The $35 bill that broke Hotmail|True story|True stories|In 1999, Microsoft forgot to pay a $35 bill.|55533554
What happens in the one second after you tap|Journey|How it works|You tap a link. Follow the tap.|44455543
The bell nobody heard|Fable|Little Town|This shop's bell rang 40 times today. In an empty room.|44445554
The restaurant with the invisible menu|Fable|Little Town|Everyone sat down. Nobody could read the menu.|44445554
Two identical bakeries|Side-by-side test|Tests|Same bread, same street. One sells out. Spot the difference.|45454554
The 404 page is a real place|Journey|How it works|Every broken link goes somewhere. Let's visit.|44455443
The waiter who asked 14 questions|Comedy sketch|Little Town|You want one coffee. The waiter has a form.|45544554
Spot the fake inbox|Interactive quiz|Safety|One of these three emails is a trap. You have five seconds.|45453545
The world's most polite pop-up|Comedy sketch|Little Town|Before you read this, one quick thing. And another.|44544543
Why your site is slow: the suitcase|Physical metaphor|How it works|Your homepage is packed for a ten-year holiday.|43445554
The town that forgot its own name|Fable|Little Town|Every sign in this town had a different phone number.|43345554
The review that saved a bakery|Fable, labelled fiction|Little Town|One sentence brought more people than the big sign.|43334554
How a search engine walks through your shop|Journey|How it works|A very small inspector visits your website at night.|44455554
The man who owned google.com for a minute|True story|True stories|In 2015, someone bought google.com for $12.|55531543
The password on the sticky note|Comedy sketch|Safety|The vault has nine locks. And a sticky note.|44543544
Your website at 3 a.m.|Atmosphere piece|Little Town|You're asleep. Your website has a visitor.|44444554
The robot that answered every call|Honest test|Tests|We gave the front desk to a robot for one day.|43344444
One photo, 40 times too big|Physical metaphor|How it works|This photo is stopping your page.|33344554
The queue that wasn't there|Fable|Little Town|He thought business was slow. The queue was at the wrong door.|44345554
What a padlock icon does not mean|Myth check|Safety|The padlock doesn't mean the shop is honest.|44434545
Five seconds to understand a business|Interactive quiz|Tests|Five seconds. What does this shop sell?|44454554
The abandoned cart graveyard|Atmosphere piece|Little Town|Every night, they roll in.|44445544
How spam learned your address|Journey|Safety|Your email went to one party. Look who it met.|44444544
The calendar that double-booked a wedding|Fable, labelled fiction|Little Town|Two brides. One Saturday. One spreadsheet.|44444544
The first web server's handwritten note|True story|True stories|The whole web once depended on a sticker.|44442543
The button that said Submit|Side-by-side test|Tests|Nobody dreams of submitting.|33344554
The contact form that went nowhere|Fable|Little Town|He got 200 messages. They fell into a hole behind the wall.|44445554
A website's birthday party|Fable|Little Town|It's ten years old today. Nobody has changed its clothes.|33444544""".splitlines()]
NOTE = {"The $300 million button": "At least 7 existing videos found; most with few views", "The $35 bill that broke Hotmail": "At least 5 existing Shorts found: compete on visuals and the practical ending", "The man who owned google.com for a minute": "Very crowded: 13+ existing Shorts found", "The first web server's handwritten note": "Crowded: several existing Shorts found", "The robot that answered every call": "Only make it if the test is really run"}
PICK = ["V03", "V02", "V01"]
rows = [dict(concept=c[0], format=c[1], pillar=c[2], hook=c[3], **dict(zip(K, map(int, c[4]))), total=sum(map(int, c[4])), note=NOTE.get(c[0], "")) for c in C]
rows.sort(key=lambda r: -r["total"])
for i, r in enumerate(rows, 1): r["rank"] = i; r["status"] = next((f"Produced ({v})" for v, n in zip(PICK, [C[0][0], C[1][0], C[2][0]]) if n == r["concept"]), "First ten" if i <= 10 else "Backlog")
def out(p, rows, cols): p.parent.mkdir(exist_ok=True); w = csv.DictWriter(p.open("w", newline=""), cols, extrasaction="ignore"); w.writeheader(); w.writerows(rows)
out(CH / "research/concepts_ranked.csv", rows, ["rank", "concept", "format", "pillar", "hook", *K, "total", "status", "note"])
order = [r for r in rows if r["status"].startswith("Produced")]; rest = [r for r in rows if r not in order]
while rest:   # never the same format two days running
    n = next((r for r in rest if r["format"].split(",")[0] != order[-1]["format"].split(",")[0]), rest[0]); order.append(n); rest.remove(n)
d0 = dt.date(2027, 1, 4)
out(CH / "content_calendar/calendar_30_days.csv", [dict(day=i + 1, date=d0 + dt.timedelta(i), test_slot=["12:00 New York", "18:00 New York"][i % 2], concept=r["concept"], format=r["format"], pillar=r["pillar"], state="Finished, waiting for your review" if r["status"].startswith("Produced") else "Planned", publish_approval="Not given") for i, r in enumerate(order)], ["day", "date", "test_slot", "concept", "format", "pillar", "state", "publish_approval"])
for r in rows[:12]: print(r["rank"], r["total"], r["concept"], r["status"])
