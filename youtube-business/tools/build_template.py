"""Builds the free viewer template (production/assets/pay-yourself-planner.xlsx).

Only this script needs a library: pip install openpyxl. The finished file is already in the
workspace, so run this only if you want to change the template.
"""
from pathlib import Path

from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.formatting.rule import CellIsRule
from openpyxl.styles import Alignment, Font, PatternFill

OUT = Path(__file__).resolve().parent.parent / "production/assets/pay-yourself-planner.xlsx"
MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
INCOME = [4200, 1800, 5600, 900, 3100, 6400, 2500, 1200, 7000, 3900, 1500, 4300]
SPRUCE, MIST, GOLD, CORAL = "12372A", "DDE7E3", "FFF1C2", "F9D3CA"
MONEY = '#,##0;[Red]-#,##0'


def fill(color):
    return PatternFill("solid", fgColor=color)


def sheet(ws, title, note, stressed):
    ws["A1"], ws["A2"] = title, note
    ws["A1"].font = Font(bold=True, size=16, color=SPRUCE)
    ws["A2"].font = Font(italic=True, color="555555")
    if stressed:
        inputs = [("Opening balance", "=Plan!B3"), ("Floor (never go below)", "=Plan!B4"),
                  ("Tax set-aside", "=Plan!B5"), ("Monthly pay to test", "=Plan!B6")]
    else:
        inputs = [("Opening balance", 2000), ("Floor (never go below)", 1000),
                  ("Tax set-aside", 0.25), ("Monthly pay to test", 2350)]
    for r, (label, value) in enumerate(inputs, 3):
        ws.cell(r, 1, label)
        c = ws.cell(r, 2, value)
        c.number_format = "0%" if r == 5 else MONEY
        if not stressed:
            c.fill = fill(GOLD)
    results = [("Level pay limit", "=MAX(0,MIN(G10:G21))"), ("Tightest month", "=INDEX(A10:A21,MATCH(MIN(G10:G21),G10:G21,0))"),
               ("Average available", "=AVERAGE(E10:E21)"), ("Lowest balance at tested pay", "=MIN(H10:H21)")]
    for r, (label, value) in enumerate(results, 3):
        ws.cell(r, 4, label)
        c = ws.cell(r, 7, value)
        c.number_format, c.font, c.fill = MONEY, Font(bold=True), fill(MIST)
    if stressed:
        for col, (label, value) in enumerate([("Late invoice: due in month no.", 3), ("Amount that is late", 3000), ("Months late", 2)]):
            ws.cell(3 + col, 9, label)
            c = ws.cell(3 + col, 10, value)
            c.fill, c.number_format = fill(GOLD), MONEY
    heads = ["Month", "Money in", "Business costs", "Tax set-aside", "Available", "Running total", "Highest level pay so far", "Balance at tested pay", "Check"]
    for i, h in enumerate(heads, 1):
        c = ws.cell(9, i, h)
        c.font, c.fill = Font(bold=True, color="FFFFFF"), fill(SPRUCE)
        c.alignment = Alignment(wrap_text=True, vertical="center")
    for i, m in enumerate(MONTHS):
        r = 10 + i
        if stressed:
            ws.cell(r, 1, f"=Plan!A{r}")
            ws.cell(r, 2, f"=Plan!B{r}-IF(ROWS(A$10:A{r})=$J$3,$J$4,0)+IF(ROWS(A$10:A{r})=$J$3+$J$5,$J$4,0)")
            ws.cell(r, 3, f"=Plan!C{r}")
        else:
            for c, v in ((1, m), (2, INCOME[i]), (3, 300)):
                ws.cell(r, c, v)
                ws.cell(r, c).fill = fill(GOLD)
        ws.cell(r, 4, f"=B{r}*$B$5")
        ws.cell(r, 5, f"=B{r}-C{r}-D{r}")
        ws.cell(r, 6, f"=SUM(E$10:E{r})")
        ws.cell(r, 7, f"=($B$3-$B$4+F{r})/ROWS(F$10:F{r})")
        ws.cell(r, 8, f"=$B$3+F{r}-$B$6*ROWS(F$10:F{r})")
        ws.cell(r, 9, f'=IF(H{r}<0,"Overdrawn",IF(H{r}<$B$4,"Below floor","OK"))')
        for c in range(2, 9):
            ws.cell(r, c).number_format = MONEY
    ws.conditional_formatting.add("H10:H21", CellIsRule(operator="lessThan", formula=["$B$4"], fill=fill(CORAL)))
    for col, w in zip("ABCDEFGHIJ", (24, 12, 12, 12, 12, 12, 16, 16, 30, 10)):
        ws.column_dimensions[col].width = w
    ws.row_dimensions[9].height = 34
    ws.freeze_panes = "A10"
    chart = BarChart()
    chart.title, chart.height, chart.width = "Balance at the pay you are testing", 8, 20
    chart.add_data(Reference(ws, min_col=8, min_row=9, max_row=21), titles_from_data=True)
    chart.set_categories(Reference(ws, min_col=1, min_row=10, max_row=21))
    chart.legend = None
    chart.x_axis.delete = chart.y_axis.delete = False
    chart.series[0].graphicalProperties.solidFill = SPRUCE
    ws.add_chart(chart, "A24")


wb = Workbook()
ws = wb.active
ws.title = "Start here"
lines = [
    ("Pay Yourself Planner", True), ("Finds the highest level monthly pay that keeps your business account above a floor you choose.", False), ("", False),
    ("How to use it", True), ("1. Make your own copy.", False), ("2. On the Plan tab, change only the yellow cells. The numbers in there now are made-up examples.", False),
    ("3. Enter the money you expect in each of the next 12 months. Leave out work that is not agreed.", False),
    ("4. Set your own tax percentage. 25% is a placeholder, not a recommendation.", False), ("5. Read 'Level pay limit' and see which month sets it.", False),
    ("6. On the Late invoice tab, move one payment later and read the number again.", False), ("7. Update it every month with what really happened.", False), ("", False),
    ("Limits", True), ("The answer is only as good as the income you type in. It does not know about costs or late payments you have not entered.", False),
    ("This is an educational planning tool, not tax, legal or financial advice.", False)]
for r, (text, bold) in enumerate(lines, 1):
    ws.cell(r, 1, text).font = Font(bold=bold, size=16 if r == 1 else 11, color=SPRUCE if bold else "222222")
ws.column_dimensions["A"].width = 110
sheet(wb.create_sheet("Plan"), "Plan", "Yellow cells are yours to change. Example figures are made up.", False)
sheet(wb.create_sheet("Late invoice"), "Late invoice test", "Copies your plan, then moves one payment later.", True)
wb.save(OUT)
print("wrote", OUT)
