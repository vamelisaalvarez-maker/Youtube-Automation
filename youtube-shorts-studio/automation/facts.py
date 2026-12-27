#!/usr/bin/env python3
"""Every number spoken in batch 1, recomputed from its sources. Fails if a script claim stops being true.
Sources are listed per video in research/fact_checks.md. Run: python3 automation/facts.py"""
import json, math
from pathlib import Path

F, rows = {}, []
def claim(vid, said, value, lo, hi, unit=""):
    ok = lo <= value <= hi
    rows.append((vid, said, value, unit, ok)); F.setdefault(vid, {})[said] = value
    assert ok, f"{vid}: '{said}' but computed {value} {unit}"
sphere_d = lambda v: (6 * v / math.pi) ** (1 / 3)
C = 299_792.458  # km/s

# S01 planets. NASA mean (volumetric) radii, km
R = dict(Mercury=2439.7, Venus=6051.8, Mars=3389.5, Jupiter=69911, Saturn=58232, Uranus=25362, Neptune=24622)
RE, RM, AVG, FAR = 6371.0, 1737.4, 384_400, 405_500
line = 2 * sum(R.values())
claim("S01", "miss by about 3,700 km", line - (AVG - RE - RM), 3650, 3780, "km")
claim("S01", "farthest: gap grows by over 20,000 km", FAR - AVG, 20_000, 22_000, "km")
claim("S01", "all seven fit at the farthest", (FAR - RE - RM) - line, 1, 1e6, "km spare")
# S02 gold. World Gold Council: 219,891 t at end 2025, 224,200 t at end Q3 2026
for t in (219_891, 224_200):
    side = (t / 19.32) ** (1 / 3)
    claim("S02", f"cube about 22.5 m wide ({t} t)", side, 22.3, 22.75, "m")
    claim("S02", f"iron of about 30 Eiffel Towers ({t} t / 7,300 t)", t / 7300, 29, 31.5)
    claim("S02", f"your share is about 1 cm wide ({t} t)", (t * 1e6 / 8.2e9 / 19.32) ** (1 / 3), 1.05, 1.2, "cm")
claim("S02", "shorter than a tennis court (23.77 m)", 23.77 - (224_200 / 19.32) ** (1 / 3), 0.5, 2, "m spare")
# S03 cash. US note 0.0043 in thick
T = 0.0043 * 0.0254
claim("S03", "$1 million is waist height", 1e4 * T, 1.0, 1.15, "m")
claim("S03", "$1 billion beats the Burj Khalifa (828 m)", 1e7 * T, 829, 1200, "m")
claim("S03", "$1 trillion is almost 1,100 km", 1e10 * T / 1000, 1080, 1100, "km")
# S04 steel ball. 1 kg, terminal speed with drag 0.47 in seawater of 1,040 kg/m3
r = (3 / (4 * math.pi * 7850)) ** (1 / 3)
v = math.sqrt(8 / 3 * r * 9.81 * (7850 / 1040 - 1) / 0.47)
claim("S04", "size of a plum", 200 * r, 5.5, 7, "cm")
claim("S04", "past 200 m in one minute", 60 * v, 195, 215, "m")
claim("S04", "passes Titanic depth (3,800 m) at about 19 min", 3800 / v / 60, 18.3, 19.6, "min")
claim("S04", "Everest would be 2 km under", 10_935 - 8_849, 2000, 2200, "m")
claim("S04", "about 54 minutes", 10_935 / v / 60, 53, 55, "min")
# S05 light
claim("S05", "laps Earth 7.5 times a second", C / 40_075, 7.4, 7.6)
claim("S05", "Moon flash, surface to surface", (AVG - RE - RM) / C, 1.24, 1.27, "s")
claim("S05", "Sun is 8 minutes away", 149.6e6 / C / 60, 8, 8.4, "min")
claim("S05", "Mars at its closest is 3 minutes", 54.6e6 / C / 60, 2.95, 3.1, "min")
claim("S05", "you would watch this about seven times", 54.6e6 / C / json.loads((Path(__file__).resolve().parent.parent / "voiceovers/S05.json").read_text())["duration"], 6.7, 7.3)
# S06 water. USGS volumes, km3
claim("S06", "all water: ball 1,385 km wide", sphere_d(1.386e9), 1375, 1395, "km")
claim("S06", "liquid fresh water: ball 273 km wide", sphere_d(10_633_450), 270, 276, "km")
claim("S06", "lakes and rivers: ball 56 km wide", sphere_d(93_113), 55.5, 56.8, "km")
# S07 rings. A ring outer edge 136,775 km; typical thickness 10 m; paper 0.1 mm
W = 2 * 136_775
claim("S07", "about 270,000 km edge to edge", W, 265_000, 280_000, "km")
claim("S07", "paper sheet nearly 3 km across", W * (0.0001 / 10), 2.6, 3, "km")
# S08 neutron star. 1.4 solar masses, 10 km radius
g = 1.4 * 1.32712e20 / 10_000 ** 2
claim("S08", "gravity over 100 billion times Earth's", g / 9.81, 1e11, 5e11)
claim("S08", "coin from 1 m lands at nearly 2,000 km/s", math.sqrt(2 * g) / 1000, 1850, 2000, "km/s")
# S09 Kola
claim("S09", "0.2% of the way to the centre", 12.262 / 6371 * 100, 0.18, 0.205, "%")
claim("S09", "deeper than the ocean (10,935 m)", 12_262 - 10_935, 1, 5000, "m deeper")
claim("S09", "deeper than Everest is tall", 12_262 - 8_849, 1, 5000, "m deeper")
# S10 people. 62 kg average, 985 kg/m3
for n in (8.2e9, 8.3e9):
    vol = n * 62 / 985
    claim("S10", f"ball about 1 km wide ({n:.1e})", sphere_d(vol), 980, 1015, "m")
    claim("S10", f"Grand Canyon holds it about 8,000 times ({n:.1e})", 4.17e12 / vol, 7800, 8200)

if __name__ == "__main__":
    for x in rows: print(f"{x[0]}  {'ok' if x[4] else 'NO'}  {x[2]:>16,.2f} {x[3]:<10} {x[1]}")
    out = Path(__file__).resolve().parent.parent / "research/fact_values.json"
    out.write_text(json.dumps(F, indent=1)); print(len(rows), "claims hold")
