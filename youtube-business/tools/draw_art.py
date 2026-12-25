"""Draws the logo, banner and thumbnail drafts as SVG (no installs). Fonts: Inter, which is free (SIL Open Font License)."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SPRUCE, MIST, GOLD, CORAL, WHITE = "#12372A", "#DDE7E3", "#F5B700", "#E4572E", "#FFFFFF"
AVAILABLE = [2850, 1050, 3900, 375, 2025, 4500, 1575, 600, 4950, 2625, 825, 2925]
BALANCE = [2500, 1200, 2750, 775, 450, 2600, 1825, 75, 2675, 2950, 1425, 2000]


def text(x, y, s, size, color, anchor="start", weight=900):
    return f'<text x="{x}" y="{y}" font-family="Inter, Arial, sans-serif" font-weight="{weight}" font-size="{size}" fill="{color}" text-anchor="{anchor}">{s}</text>'


def bars(data, x, base, width, height, color, bad=None):
    step, top = width / len(data), max(data)
    out = []
    for i, v in enumerate(data):
        h = max(v / top * height, 10)
        out.append(f'<rect x="{x + i * step:.1f}" y="{base - h:.1f}" width="{step * 0.72:.1f}" height="{h:.1f}" fill="{CORAL if i == bad else color}"/>')
    return "".join(out)


def save(path, w, h, bg, *parts):
    p = ROOT / path
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}"><rect width="{w}" height="{h}" fill="{bg}"/>{"".join(parts)}</svg>\n', encoding="utf-8")


def mark(x, y, s):
    """Four uneven bars held by one level line."""
    hs = (0.42, 0.78, 0.3, 0.6)
    b = "".join(f'<rect x="{x + i * s * .25:.1f}" y="{y + s - s * v:.1f}" width="{s * .17:.1f}" height="{s * v:.1f}" fill="{MIST}"/>' for i, v in enumerate(hs))
    return b + f'<rect x="{x - s * .08:.1f}" y="{y + s * .47:.1f}" width="{s * 1.08:.1f}" height="{s * .09:.1f}" fill="{GOLD}"/>'


save("production/assets/brand/logo.svg", 800, 800, SPRUCE, mark(208, 190, 420))
save("production/assets/brand/banner.svg", 2048, 1152, SPRUCE,
     bars([v * .8 for v in AVAILABLE * 2], 0, 1152, 2048, 300, "#1C4A3A"),
     mark(440, 470, 180), text(690, 585, "Even Month", 124, WHITE), text(694, 655, "Plan your pay when your income isn't steady", 41, MIST, weight=600))
# A: the number and the failed bar share the right side, the YouTube duration badge covers the bottom right corner
save("thumbnails/drafts/L01-A.svg", 1280, 720, SPRUCE,
     bars(BALANCE, 50, 720, 1200, 330, MIST, bad=7),
     text(50, 250, "$75 LEFT", 250, WHITE),
     f'<path d="M 795 300 L 795 640" stroke="{CORAL}" stroke-width="16" stroke-dasharray="30 18"/>')
save("thumbnails/drafts/L01-B.svg", 1280, 720, MIST,
     text(70, 300, "$2,350", 300, SPRUCE), f'<rect x="50" y="185" width="1130" height="26" fill="{CORAL}"/>',
     f'<rect x="0" y="380" width="1280" height="340" fill="{SPRUCE}"/>', text(70, 655, "$2,234", 300, GOLD))
gap = "".join(f'<rect x="{70 + i * 235}" y="480" width="205" height="240" fill="{SPRUCE}"/>' for i in (0, 1, 3, 4))
save("thumbnails/drafts/L01-C.svg", 1280, 720, GOLD, gap,
     text(70, 210, "PAID", 200, SPRUCE), text(70, 400, "LATE", 200, SPRUCE),
     f'<g transform="rotate(9 900 270)"><rect x="740" y="60" width="320" height="410" fill="{WHITE}"/>'
     + "".join(f'<rect x="780" y="{y}" width="{w}" height="22" fill="{MIST}"/>' for y, w in ((110, 150), (190, 240), (240, 240), (290, 190)))
     + f'<rect x="780" y="385" width="240" height="38" fill="{CORAL}"/></g>')
print("Drew the logo, banner and three thumbnail drafts.")
