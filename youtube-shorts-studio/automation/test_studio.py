#!/usr/bin/env python3
"""Fast checks of the parts that must not fail: the approval gate, analytics and the data files.   python3 automation/test_studio.py"""
import csv, json, os, shutil, subprocess, sys, tempfile, unittest
from pathlib import Path
R = Path(__file__).resolve().parent.parent; sys.path.insert(0, str(R / "automation"))
from catalog import V, SRC
class T(unittest.TestCase):
    def setUp(s):
        s.d = Path(tempfile.mkdtemp()); (s.d / "automation").mkdir(); [shutil.copy(R / "automation" / f, s.d / "automation") for f in ("publish.py", "catalog.py", "analytics.py")]; [shutil.copytree(R / f, s.d / f) for f in ("scripts", "voiceovers")]
        s.f = s.d / "final-videos/S01-planets-between-earth-and-moon"; s.f.mkdir(parents=True); (s.f / "S01-planets-between-earth-and-moon.mp4").write_bytes(b"video"); s.qa(True)
    def tearDown(s): shutil.rmtree(s.d)
    def qa(s, ok): (s.f / "qa_report.json").write_text(json.dumps({"passed": ok}))
    def run_(s, *a, **env): r = subprocess.run([sys.executable, *a], cwd=s.d, capture_output=True, text=True, env={k: v for k, v in os.environ.items() if not k.startswith("YT_")} | env); return r.returncode, r.stdout + r.stderr
    pub = lambda s, *a: s.run_("automation/publish.py", *a)
    def test_no_upload_without_approval(s): c, o = s.pub("upload", "S01"); s.assertNotEqual(c, 0); s.assertIn("not approved", o)
    def test_approval_needs_a_name(s): s.assertNotEqual(s.pub("approve", "S01")[0], 0)
    def test_failed_quality_blocks_even_if_approved(s): s.pub("approve", "S01", "--by", "Test"); s.qa(False); s.assertIn("quality", s.pub("upload", "S01")[1])
    def test_changed_file_needs_new_approval(s): s.pub("approve", "S01", "--by", "Test"); (s.f / "S01-planets-between-earth-and-moon.mp4").write_bytes(b"other"); s.assertIn("changed after", s.pub("upload", "S01")[1])
    def test_rejected_is_blocked(s): s.pub("reject", "S01", "--by", "Test", "--why", "hook"); s.assertIn("not approved", s.pub("upload", "S01")[1])
    def test_approved_stops_at_missing_credentials(s): s.pub("approve", "S01", "--by", "Test"); c, o = s.pub("upload", "S01"); s.assertNotEqual(c, 0); s.assertIn("YT_REFRESH_TOKEN", o); s.assertIn("no credentials", (s.d / "automation/logs/publish.jsonl").read_text())
    def test_never_public(s): t = (R / "automation/publish.py").read_text(); s.assertIn('privacyStatus="private"', t); s.assertNotIn('"public"', t); s.assertNotIn("videos?part=status", t)
    def test_analytics(s):
        a = s.d / "a"; a.mkdir(); s.assertIn("0 videos", s.run_("automation/analytics.py", "report", ANALYTICS_DIR=str(a))[1]); s.assertIn("No numbers yet", (a / "dashboard.html").read_text())
        t = json.loads((R / "scripts/batch1.json").read_text())["S01"]["title"]; (a / "e.csv").write_text(f'Content,Video title,Views,Subscribers\nx,Total,,\nx,"{t}","1,234",5\nx,Other,3,1\n')
        for _ in 1, 2: o = s.run_("automation/analytics.py", "import", str(a / "e.csv"), "--date", "2027-01-11", ANALYTICS_DIR=str(a))[1]
        s.assertIn("not recognized: Total; Other", o); m = list(csv.DictReader(open(a / "metrics.csv"))); s.assertEqual([(r["id"], r["views"], r["likes"]) for r in m], [("S01", "1,234", "")]); s.assertIn("Too early", (a / "reports/2027-01-11.md").read_text())
    def test_catalog(s):
        for i, v in V.items():
            for k in v["shots"]: s.assertEqual(k.count("|"), 2, (i, k))
            for x in v["src"]: s.assertIn(x, SRC)
            maps = any(w in (R / f"automation/engine/scenes/{i}.js").read_text() for w in ("earth(", "planet(", "saturn(", "sun.jpg", "mars.jpg")); s.assertEqual(bool(v["credit"]), maps, f"{i}: map credit")
    def test_backlog_and_calendar(s):
        b = list(csv.DictReader(open(R / "research/backlog.csv"))); c = list(csv.DictReader(open(R / "content-calendar/30_day_calendar.csv"))); s.assertGreaterEqual(len({r["working_title"] for r in b}), 100); s.assertEqual({int(r["day"]) for r in c}, set(range(1, 31))); s.assertEqual(sum(int(r["day"]) <= 7 for r in c), 14); s.assertEqual({r["id"] for r in c if r["id"][0] == "S"}, set(V)); s.assertEqual(len({r["id"] for r in c}), len(c))
unittest.main(verbosity=1)
