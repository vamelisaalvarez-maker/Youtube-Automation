#!/usr/bin/env python3
"""Real numbers only. Reads analytics/metrics.csv and writes analytics/dashboard.html plus a weekly report. Never fills a gap with a guess.
  analytics.py import export.csv --date 2027-01-11   add a YouTube Studio export (Analytics > Advanced mode > Export)
  analytics.py report                                rebuild dashboard and report
ANALYTICS_DIR overrides the folder (used by the test)."""
import csv, datetime as dt, html, json, os, sys
from pathlib import Path
from catalog import V
R = Path(__file__).resolve().parent.parent; D = Path(os.environ.get("ANALYTICS_DIR", R / "analytics")); M = D / "metrics.csv"; T = json.loads((R / "scripts/batch1.json").read_text())
NUM = {"views": ("Views",), "engaged_views": ("Engaged views",), "stayed_to_watch_pct": ("Stayed to watch (%)", "Viewed (vs. swiped away) (%)"), "avg_percentage_viewed": ("Average percentage viewed (%)",), "subscribers_gained": ("Subscribers", "Subscribers gained"), "likes": ("Likes",), "comments": ("Comments added", "Comments"), "shares": ("Shares",), "returning_viewers": ("Returning viewers",), "watch_hours": ("Watch time (hours)",), "revenue_usd": ("Estimated revenue (USD)",)}
F = ["snapshot_date", "id", *NUM]
f = lambda x: float(str(x).replace(",", "").rstrip("%")) if str(x or "").strip() not in ("", "-") else None
def load():
    if not M.exists(): return []
    return [{**r, **{k: f(r[k]) for k in NUM}} for r in csv.DictReader(open(M))]
def imp(path, date):
    dt.date.fromisoformat(date); old = [r for r in csv.DictReader(open(M))] if M.exists() else []; ids = {T[i]["title"]: i for i in V}; ids |= {a: i for i in V for a in V[i]["alts"]}; new, unknown = [], []
    for r in csv.DictReader(open(path, encoding="utf-8-sig")):
        name = r.get("Video title", "")
        if not name: continue
        if name not in ids: unknown.append(name); continue
        new.append(dict(snapshot_date=date, id=ids[name], **{k: next((r[h] for h in hs if r.get(h)), "") for k, hs in NUM.items()}))
    keep = [r for r in old if not any(r["snapshot_date"] == date and r["id"] == n["id"] for n in new)]
    with open(M, "w", newline="") as h: w = csv.DictWriter(h, F); w.writeheader(); w.writerows(keep + new)
    print(len(new), "videos imported", "| not recognized: " + "; ".join(unknown) if unknown else "")
def advice(cur):
    out = []; big = [r for r in cur if (r["views"] or 0) >= 500]
    if len(big) < 5: return ["Fewer than five videos have 500 views. Too early to change anything. Keep publishing and compare again next week."]
    for r in sorted(big, key=lambda r: -(r["views"] or 0)):
        s, a, n = r["stayed_to_watch_pct"], r["avg_percentage_viewed"], T[r["id"]]["title"]
        if s is not None and s < 60: out.append(f"\"{n}\": only {s:.0f}% stayed. Change the first shot and the first line, keep the idea.")
        elif a is not None and a < 70: out.append(f"\"{n}\": people stay at first but watch {a:.0f}% on average. Cut the middle and bring the payoff forward.")
        elif s is not None and s >= 75 and (a or 0) >= 85: out.append(f"\"{n}\": strong ({s:.0f}% stayed, {a:.0f}% watched). Make the next video in the \"{V[r['id']]['series']}\" series.")
    return out or ["Nothing stands out. Keep the mix as it is."]
def group(cur, key):
    g = {}
    for r in cur:
        if r["views"] is not None: g.setdefault(key(r["id"]), []).append(r["views"])
    med = lambda x: sorted(x)[len(x) // 2] if len(x) % 2 else sum(sorted(x)[len(x) // 2 - 1: len(x) // 2 + 1]) / 2
    return sorted(((k, med(v), len(v)) for k, v in g.items()), key=lambda x: -x[1])
def report():
    rows = load(); e = html.escape; dates = sorted({r["snapshot_date"] for r in rows}); cur = [r for r in rows if r["snapshot_date"] == dates[-1]] if dates else []; prev = {r["id"]: r for r in rows if len(dates) > 1 and r["snapshot_date"] == dates[-2]}
    tot = lambda k: None if not any(r[k] is not None for r in cur) else sum(r[k] or 0 for r in cur); fm = lambda x, u="": "no data" if x is None else f"{x:,.2f}" if u == "$" else f"{x:,.0f}{u}"; cur.sort(key=lambda r: -(r["views"] or 0)); top = max([r["views"] or 0 for r in cur] + [1])
    tiles = "".join(f"<div class=t><span>{n}</span><b>{fm(tot(k), u)}</b></div>" for n, k, u in (("Total views", "views", ""), ("Engaged views", "engaged_views", ""), ("Subscribers gained", "subscribers_gained", ""), ("Shares", "shares", ""), ("Revenue, USD", "revenue_usd", "$")))
    bars = "".join(f"<div class=r title=\"{e(T[r['id']]['title'])}: {fm(r['views'])} views\"><span>{e(T[r['id']]['title'])}</span><i><u style='width:{(r['views'] or 0) / top * 100:.1f}%'></u></i><b>{fm(r['views'])}</b></div>" for r in cur)
    cols = ("views", "stayed_to_watch_pct", "avg_percentage_viewed", "subscribers_gained", "likes", "comments", "shares", "returning_viewers"); table = "".join("<tr><td>" + e(T[r["id"]]["title"]) + "</td>" + "".join(f"<td>{fm(r[c], '%' if 'pct' in c or 'percentage' in c else '')}</td>" for c in cols) + "</tr>" for r in cur)
    body = f"<div class=k>{tiles}</div><h2>Views by video</h2><section>{bars}</section><h2>All numbers</h2><div class=x><table><tr><th>Video</th>" + "".join("<th>" + n + "</th>" for n in ("Views", "Stayed", "Watched", "Subs", "Likes", "Comments", "Shares", "Returning")) + f"</tr>{table}</table></div><h2>What to do next</h2><ul>" + "".join(f"<li>{e(a)}</li>" for a in advice(cur)) + "</ul>" if cur else "<section class=empty><b>No numbers yet</b><p>The channel is not live. After the first uploads, export a report from YouTube Studio and run:</p><code>python3 automation/analytics.py import export.csv --date YYYY-MM-DD</code></section>"
    (D / "dashboard.html").write_text(f"""<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Scalebar numbers</title><style>
@font-face{{font-family:Archivo;font-weight:800;src:url(../../assets/fonts/Archivo_800ExtraBold.ttf)}}@font-face{{font-family:Archivo;font-weight:600;src:url(../../assets/fonts/Archivo_600SemiBold.ttf)}}
:root{{--b:#f7f5f0;--s:#fff;--i:#141a24;--m:#566274;--l:#dcd9d0;--o:#d9530c}}@media(prefers-color-scheme:dark){{:root{{--b:#0d1118;--s:#151b25;--i:#f6f1e7;--m:#9aa7b8;--l:#2a3341;--o:#ff6a1a}}}}
*{{box-sizing:border-box}}body{{margin:0;background:var(--b);color:var(--i);font:600 15px/1.5 Archivo,sans-serif}}main{{max-width:1080px;margin:auto;padding:40px 20px 80px}}h1{{font-weight:800;font-size:32px;margin:0}}h2{{font-weight:800;font-size:18px;margin:36px 0 12px}}p,.d{{color:var(--m);margin:4px 0}}section{{background:var(--s);border:1px solid var(--l);border-radius:8px;padding:20px}}
.k{{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-top:28px}}.t{{background:var(--s);border:1px solid var(--l);border-radius:8px;padding:14px 16px}}.t span{{color:var(--m);display:block;font-size:13px}}.t b{{font-size:26px;font-weight:800}}
.r{{display:grid;grid-template-columns:minmax(120px,320px) 1fr 80px;gap:14px;align-items:center;padding:6px 4px}}.r:hover{{background:var(--b)}}.r span{{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}}.r u{{display:block;height:14px;background:var(--o);border-radius:0 4px 4px 0;min-width:2px}}.r b{{text-align:right;font-variant-numeric:tabular-nums}}
.x{{overflow:auto;background:var(--s);border:1px solid var(--l);border-radius:8px}}table{{border-collapse:collapse;width:100%;font-size:14px}}td,th{{padding:9px 12px;border-bottom:1px solid var(--l);text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}}td:first-child,th:first-child{{text-align:left;white-space:normal;min-width:200px}}th{{color:var(--m)}}code{{display:block;overflow:auto;background:var(--b);padding:12px;border-radius:6px;font:13px ui-monospace,monospace}}.empty{{margin-top:28px}}</style><main><h1>Scalebar numbers</h1><div class=d>{'From YouTube Studio, ' + dates[-1] if dates else 'Waiting for the first export'}</div>{body}</main></html>""")
    if cur:
        g = lambda t, k: f"\n### By {t}\n\n| {t.capitalize()} | Median views | Videos |\n|---|---|---|\n" + "\n".join(f"| {a} | {b:,.0f} | {n} |" for a, b, n in group(cur, k)) + "\n"; hot = cur[:3]; low = cur[-3:] if len(cur) > 5 else []
        chg = [f"- {T[r['id']]['title']}: {fm(r['views'])} views" + (f" ({r['views'] - prev[r['id']]['views']:+,.0f} since {dates[-2]})" if r["id"] in prev and prev[r["id"]]["views"] is not None and r["views"] is not None else "") for r in cur]
        length = lambda i: (lambda s: "under 25 s" if s < 25 else "25 to 28 s" if s < 28 else "28 s and up")(json.loads((R / f"voiceovers/{i}.json").read_text())["duration"])
        (D / "reports").mkdir(exist_ok=True); (D / f"reports/{dates[-1]}.md").write_text(f"# Week ending {dates[-1]}\n\nViews: {fm(tot('views'))}. Subscribers gained: {fm(tot('subscribers_gained'))}. Revenue: {fm(tot('revenue_usd'), '$')}.\n\n## Best\n\n" + "\n".join(f"- {T[r['id']]['title']}" for r in hot) + ("\n\n## Weakest\n\n" + "\n".join(f"- {T[r['id']]['title']}" for r in low) if low else "") + "\n\n## Every video\n\n" + "\n".join(chg) + "\n\n## Patterns\n" + g("pillar", lambda i: V[i]["pillar"]) + g("hook", lambda i: V[i]["hook"]) + g("length", length) + "\n## Next week\n\n" + "\n".join("- " + a for a in advice(cur)) + "\n")
    print("dashboard written,", len(cur), "videos with data")
a = sys.argv[1:]
if a[:1] == ["import"] and "--date" in a: imp(a[1], a[a.index("--date") + 1]); report()
elif a[:1] == ["report"]: report()
else: raise SystemExit(__doc__)
