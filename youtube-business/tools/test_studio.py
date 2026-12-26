import contextlib
import io
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import studio  # noqa: E402

REAL = studio.ROOT


class Workspace(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp()) / "w"
        shutil.copytree(REAL, self.tmp, ignore=shutil.ignore_patterns("__pycache__"))
        studio.ROOT = self.tmp

    def tearDown(self):
        studio.ROOT = REAL
        shutil.rmtree(self.tmp.parent)

    def run_tool(self, *args):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            try:
                code = studio.main(list(args))
            except SystemExit as e:
                code = e.code
        return code, out.getvalue() + err.getvalue()

    def status(self, vid):
        return next(r for r in studio.rows(self.tmp / "CONTENT_CALENDAR.csv") if r["ID"] == vid)["Production status"]

    def test_workspace_passes_its_own_checks(self):
        self.assertEqual(studio.problems(), [])

    def test_nothing_is_approved_without_a_person(self):
        for status in ("Approved", "Scheduled", "Published"):
            code, out = self.run_tool("calendar", "L01", status)
            self.assertEqual(code, 1)
            self.assertIn("not ticked", out)
        self.assertEqual(self.status("L01"), "Script draft")
        path = self.tmp / "seo/publishing_checklists/L01-checklist.md"
        path.write_text(path.read_text().replace("- [ ]", "- [x]"))
        code, out = self.run_tool("calendar", "L01", "Approved")
        self.assertEqual(code, 1)
        self.assertIn("'Approved by' is empty", out)
        path.write_text(path.read_text().replace("Approved by:", "Approved by: Test").replace("Approved on:", "Approved on: 2027-01-13"))
        self.assertEqual(self.run_tool("calendar", "L01", "Approved")[0], 0)
        self.assertEqual(self.status("L01"), "Approved")

    def test_check_catches_a_status_edited_by_hand(self):
        path = self.tmp / "CONTENT_CALENDAR.csv"
        path.write_text(path.read_text().replace("Script draft", "Published", 1))
        self.assertTrue(any("review is not complete" in p for p in studio.problems()))

    def test_check_catches_script_drift(self):
        path = studio.script_path("S01")
        path.write_text(path.read_text() + "\n> " + "extra words " * 60)
        found = " ".join(studio.problems())
        self.assertIn("but the words take", found)

    def test_check_catches_long_title(self):
        path = studio.find("seo/titles", "S01")
        path.write_text("## Recommended title\n" + "x" * 101 + "\n")
        self.assertTrue(any("101 characters" in p for p in studio.problems()))

    def export(self, text):
        p = self.tmp / "Table data.csv"
        p.write_text(text, encoding="utf-8-sig")
        return str(p)

    def test_import_and_weekly(self):
        f = self.export("Content,Video title,Video publish time,Views,Watch time (hours),Subscribers,Impressions,Impressions click-through rate (%),Average view duration,Average percentage viewed (%)\n"
                        "Total,,,1300,40,5,20000,3.1,0:02:10,\n"
                        'abc,Your Average Month Can Empty Your Account,"Jan 16, 2027","1,250",38.5,4,19000,3.2,0:02:15,41.5\n'
                        "def,Something else,,50,1.5,1,1000,2.0,1:05,20\n")
        week = ("--start", "2027-01-11", "--end", "2027-01-17")
        self.assertEqual(self.run_tool("import", f, *week)[0], 0)
        tracker = self.tmp / "analytics/performance_tracker.csv"
        data = studio.rows(tracker)
        self.assertEqual(len(data), 2)  # the Total row is not a video
        self.assertEqual((data[0]["ID"], data[0]["Avg view duration (s)"], data[1]["Avg view duration (s)"]), ("S01", "135", "65"))
        data[0]["Product sales"] = "3"
        studio.write_rows(tracker, studio.TRACKER, data)
        self.run_tool("import", f, *week)  # loading the week again keeps typed-in values and adds nothing
        data = studio.rows(tracker)
        self.assertEqual((len(data), data[0]["Product sales"]), (2, "3"))
        self.assertEqual(self.run_tool("weekly")[0], 0)
        report = (self.tmp / "analytics/weekly_reports/2027-01-17.md").read_text()
        self.assertIn("| Views | 1,300 | no data |", report)
        self.assertIn("Too few to judge", report)
        self.assertEqual(self.run_tool("weekly")[0], 1)  # does not overwrite your notes

    def test_weekly_never_invents_data(self):
        self.assertIn("No measured data yet", self.run_tool("weekly")[1])
        self.assertEqual(list((self.tmp / "analytics/weekly_reports").glob("*.md")), [])

    def test_import_refuses_other_files(self):
        code, out = self.run_tool("import", self.export("a,b\n1,2\n"), "--start", "2027-01-11", "--end", "2027-01-17")
        self.assertEqual(code, 1)
        self.assertIn("does not look like", out)

    def test_new_does_not_overwrite(self):
        before = studio.read(studio.script_path("L01"))
        self.assertEqual(self.run_tool("new", "L01", "Other")[0], 1)
        self.assertEqual(studio.read(studio.script_path("L01")), before)
        self.assertEqual(self.run_tool("new", "S50", "A new idea")[0], 0)
        self.assertTrue(any("S50: the script still has unfinished text" in p for p in studio.problems()))

    def test_captions_are_in_order(self):
        self.assertEqual(self.run_tool("captions", "L01")[0], 0)
        text = (self.tmp / "production/voiceovers/L01-captions-DRAFT.srt").read_text()
        times = [t for line in text.splitlines() if "-->" in line for t in line.split(" --> ")]
        self.assertEqual(times, sorted(times))
        self.assertLessEqual(max(len(x) for x in text.splitlines()), 50)

    def test_forecast_formulas(self):
        r = studio.scenario(dict(monetized_views=10000, rpm=3, qualified_clicks=100, affiliate_conversion=.1, commission=20, qualified_visitors=200,
                                 product_conversion=.05, price=20, platform_fee_rate=.1, platform_fee_fixed=.5, sponsorship=50, services=0, costs=100))
        self.assertEqual((r["Ads"], r["Affiliate"], r["Digital products"], r["Total income"]), (30, 200, 200, 480))
        self.assertAlmostEqual(r["Left over, before tax"], 480 - 25 - 100)


class WorkedExample(unittest.TestCase):
    """The numbers spoken in L01 and its Shorts, worked out again from the example's inputs."""

    INCOME = [4200, 1800, 5600, 900, 3100, 6400, 2500, 1200, 7000, 3900, 1500, 4300]

    def plan(self, income):
        got = [i * .75 - 300 for i in income]
        total = [sum(got[:n]) for n in range(1, 13)]
        caps = [(2000 - 1000 + t) / n for n, t in enumerate(total, 1)]
        return got, caps, lambda pay: [2000 + t - pay * n for n, t in enumerate(total, 1)]

    def test_numbers(self):
        got, caps, balance = self.plan(self.INCOME)
        self.assertEqual((got[0], max(got), min(got), sum(got) / 12), (2850, 4950, 375, 2350))
        self.assertEqual([i for i, b in enumerate(balance(2350)) if b < 1000], [3, 4, 7])
        self.assertEqual((min(balance(2350)), balance(375)[-1]), (75, 25700))
        self.assertEqual((caps[0], round(caps[3]), round(min(caps)), caps.index(min(caps))), (3850, 2294, 2234, 7))
        self.assertEqual(min(balance(2234)), 1003)
        late = list(self.INCOME)
        late[2] -= 3000
        late[4] += 3000
        _, caps, balance = self.plan(late)
        self.assertEqual((round(min(caps)), balance(2234)[3]), (1731, -1011))
        script = studio.read(studio.script_path("L01"))
        for shown in ("$2,350", "$75", "$25,700", "−$1,011", "$1,731", "2,850"):
            self.assertIn(shown, script)


if __name__ == "__main__":
    unittest.main()
