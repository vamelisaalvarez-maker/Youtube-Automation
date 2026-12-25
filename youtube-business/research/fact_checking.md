# Fact checking

Every number or factual claim in a script goes here before recording. The last column is for you.

## L01, S01, S02, S03: the worked example
Made-up inputs: opening balance $2,000, floor $1,000, tax set-aside 25%, costs $300 a month, and twelve income figures. Each result was calculated twice: once in the spreadsheet (recalculated in LibreOffice) and once in a separate Python calculation. `tools/test_studio.py` repeats the check.

| Claim | Result | Checked by calculation | You checked |
|---|--:|---|---|
| January leaves $2,850 | 4,200 − 300 − 1,050 | Yes | |
| Best and worst months | $4,950 and $375 | Yes | |
| Average available | $2,350 | Yes | |
| Paying the average: under the floor in April, May and August | $775, $450, $75 | Yes | |
| Paying the lowest month leaves this in December | $25,700 | Yes | |
| Running limit: January, April | $3,850, $2,294 | Yes | |
| Level pay limit, set by August | $2,234 | Yes | |
| Lowest balance at $2,234 | $1,003 | Yes | |
| Average minus limit | $116 | Yes | |
| Late invoice, still paying $2,234: April | −$1,011 | Yes | |
| Limit with $3,000 two months late | $1,731 | Yes | |
| Drop in the limit | $503, spoken as "about five hundred" | Yes | |

## Claims about the world in L01 and its Shorts
| Claim | Support | You checked |
|---|---|---|
| "There are two common ways to turn that column into pay" | The lowest-month approach is widely recommended [S10]. Taking the average is presented as a habit, not a statistic | |
| Tax rate and rules depend on where you live | General knowledge | |

No statistics are quoted in these scripts. If you add one, read the original source first.

## Policy review of L01 and its Shorts (draft stage)
Checked on 25 December 2026 against YouTube's current pages, read directly.

| Question | Finding |
|---|---|
| Original? | Own example, own spreadsheet, own test. Not found in the titles of the 14 channels reviewed. The basic buffer idea is common, so don't claim to have invented it |
| Templated? | S01 to S03 share one example but make three different points, which fits YouTube's rule that the substance of each video should be "materially varied". S06, S09 and S11 come close to them: give those new examples or drop them |
| Finance topic? | Education only. Disclaimer spoken and written. Use your own voice, not an AI persona [P2] |
| AI disclosure? | Not needed for AI help with the script, title or thumbnail [P3]. Needed if realistic AI scenes are added |
| Copyright? | All visuals planned as your own. Google Sheets is shown in use. Don't suggest Google endorses you |
| Title and thumbnail honest? | "$75 left" and "$2,234" are both in the video |
| Advertiser-friendly? | Nothing sensitive found |

This is a check of drafts. **The final review needs the finished video and a person.** YouTube's own review can still decide differently.

## Generated or licensed assets
| File | Made with | Licence or rights | Date |
|---|---|---|---|
| Logo, banner, thumbnail drafts | Drawn in code (`tools/draw_art.py`) with the Inter font | Your own artwork. Inter is open licence | 2026-12-25 |
| | | | |
