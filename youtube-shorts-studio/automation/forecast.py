#!/usr/bin/env python3
"""Twelve-month what-if table. Every input is an assumption you can change in S. This is arithmetic, not a prediction."""
import csv
from pathlib import Path
# month 12 numbers: Shorts a month, median views each, share of views that count as qualified, USD kept per 1,000 qualified views
S = {"conservative": dict(shorts=20, views=1500, qualified=.6, rpm=.04, clicks=.0001, buy=.01, aff=4, sales=.000004, price=9, deals=0, fee=0, cost=15),
     "moderate": dict(shorts=25, views=20000, qualified=.65, rpm=.07, clicks=.0002, buy=.015, aff=5, sales=.000008, price=9, deals=1, fee=200, cost=40),
     "optimistic": dict(shorts=30, views=400000, qualified=.7, rpm=.10, clicks=.0002, buy=.02, aff=6, sales=.00001, price=9, deals=2, fee=1500, cost=150)}
rows = []
for n, s in S.items():
    v = s["shorts"] * s["views"]; q = v * s["qualified"]; join = q * 3 >= 20e6; share = join and q * 3 >= 10e6; m = q if share else 0; ads = m / 1000 * s["rpm"]; aff = v * s["clicks"] * s["buy"] * s["aff"]; dig = v * s["sales"] * s["price"]; sp = s["deals"] * s["fee"]
    rows.append({"scenario": n, "shorts_per_month": s["shorts"], "median_views_per_short": s["views"], "views_per_month": v, "qualified_views_per_month": round(q), "qualified_views_90_days": round(q * 3), "meets_shorts_ad_threshold": "yes" if share else "no", "monetized_views": round(m), "rpm_after_youtube_share_usd": s["rpm"], "ad_revenue_usd": round(ads), "affiliate_usd": round(aff), "digital_products_usd": round(dig), "sponsorship_usd": sp, "gross_usd": round(ads + aff + dig + sp), "expenses_usd": s["cost"], "net_usd": round(ads + aff + dig + sp - s["cost"])})
with open(Path(__file__).resolve().parent.parent / "monetization/forecast.csv", "w", newline="") as h: w = csv.DictWriter(h, rows[0]); w.writeheader(); w.writerows(rows)
for k in rows[0]: print(f"{k:32}", *[f"{r[k]:>14,}" if not isinstance(r[k], str) else f"{r[k]:>14}" for r in rows])
