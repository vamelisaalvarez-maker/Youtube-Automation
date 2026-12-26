# Even Month: YouTube business workspace

A plan and working files for a small YouTube channel about **paying yourself when your income is uneven**, using Google Sheets.

**Where it stands:** strategy, research, one full video package and three Shorts scripts are written. **No video has been recorded, edited or uploaded.** Nothing has been bought, joined or published. Tools need Python 3.9 or later and nothing else.

## Start here
1. Read [CHANNEL_STRATEGY.md](CHANNEL_STRATEGY.md) and correct my assumptions at the end.
2. Read the first script aloud: [scripts/long_form/L01-how-much-can-you-pay-yourself.md](scripts/long_form/L01-how-much-can-you-pay-yourself.md)
3. Follow [SOP.md](SOP.md).

## What is where
| Folder or file | Contents |
|---|---|
| `NICHE_COMPARISON.md`, `COMPETITOR_RESEARCH.md`, `AUDIENCE_RESEARCH.md` | Research and the reasons for the niche |
| `CHANNEL_STRATEGY.md`, `CHANNEL_BRANDING.md`, `VIDEO_CONCEPTS.md` | Positioning, names, look, first four videos |
| `CONTENT_CALENDAR.csv` | 11 January to 9 February 2027 |
| `scripts/` | Source scripts. Edit these |
| `production/` | Storyboard, visual prompts, editing notes, voice text, the planner spreadsheet, brand art |
| `thumbnails/`, `seo/` | Concepts and drafts, titles, descriptions, checklists |
| `monetization/` | Revenue model, affiliates, products, sponsors |
| `analytics/` | Tracker (empty until you have data) and reports |
| `research/` | Sources and fact checks |
| `templates/` | Blank script, Short, checklist and monthly report |

## Tools
Run from this folder.
```bash
python3 tools/studio.py --help
```
| Command | Does |
|---|---|
| `status`, `check` | Shows what's missing, and tests timing, SEO limits, calendar and approvals |
| `new L05 "Title"` | Starts a script and checklist |
| `script L01`, `captions L01`, `metadata L01` | Makes read-aloud text, draft captions and a paste-ready upload file |
| `calendar`, `calendar L01 Recorded` | Lists what's next, changes a status |
| `import`, `weekly` | Loads a YouTube Studio export and writes a report |
| `forecast` | Recalculates the revenue scenarios |

`tools/build_template.py` rebuilds the planner (needs `pip install openpyxl`). `tools/draw_art.py` redraws the art as SVG. Tests: `python3 -m unittest discover tools`.

## Tools and costs
| Need | Free option | Optional spend |
|---|---|---|
| Spreadsheet and template sharing | Google Sheets | None |
| Screen recording | OBS Studio | None |
| Editing | DaVinci Resolve (free version) | None |
| Voice | Phone or headset, Audacity | USB microphone, roughly $40 to $70 (estimate) |
| Thumbnails | Canva free plan or GIMP | None needed |
| Selling a product | Fee per sale, no monthly plan | None until you sell |

**Minimum to start: $0.** Prices change, so check before buying.

## Your decisions
Creating accounts, the final name, recording, approving each video, publishing, joining programmes, contacting sponsors, setting prices and spending money are all yours. The tools can't do any of them.

## The app in this repository
The main folder holds a separate YouTube automation app. This workspace doesn't use it or change it.
