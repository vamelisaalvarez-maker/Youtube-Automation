# Publishing and weekly review routine

## Once, before launch
1. Decide the name (see CHANNEL_BRANDING.md) and check trademarks.
2. Create the YouTube channel, claim the handle and verify your phone number. **Then unlock advanced features** in Studio > Settings > Channel > Feature eligibility, with ID or video verification (review usually takes about 24 hours, and not everyone is offered it) or by building channel history. Until then, **the template link in your description can't be clicked and you can't pin a comment** [P8, P10].
   If advanced features aren't ready by launch day, add the template link to your channel's profile links. YouTube lists those as clickable without that condition [P8]. Tell viewers to look there.
3. Upload the logo and banner. Paste the About text.
4. Upload `pay-yourself-planner.xlsx` to Google Drive, open it as a Google Sheet, and share it as "Anyone with the link: Viewer". Use an account whose name you're happy for viewers to see. Test it in a private window.
5. Do the 30-minute comment reading in AUDIENCE_RESEARCH.md.

## Each week
| Day | Job | Time | Command |
|---|---|--:|---|
| Fri | Weekly review, choose next topic | 1 h | `import`, then `weekly` |
| Sat | Build and check the example sheet. Publish a Short | 2 h | `new L05 "Title"` |
| Sun | Write the script and log every fact. Community post | 2 h | `check` |
| Mon | Record voice and screen. Publish a Short | 2 h | `script L05` |
| Tue | Edit the long video | 2.5 h | |
| Wed | Captions, thumbnail, upload as Private. Publish a Short | 1.5 h | `captions L05`, `metadata L05` |
| Thu | Final review, approve, publish, answer comments | 1 h | `calendar L05 Approved` |

## Publishing one video
1. `python3 tools/studio.py check` and fix what it finds.
2. `python3 tools/studio.py metadata L01` and fill in every [YOUR …].
3. Upload as **Private**. Paste the details, answer the AI and paid promotion questions, set the end screen.
4. Watch the uploaded version from start to finish.
5. Work through `seo/publishing_checklists/L01-checklist.md` and sign it.
6. `python3 tools/studio.py calendar L01 Approved`. The tool refuses if anything is missing.
7. Schedule or publish in YouTube Studio, then set the status to Published.

**The tools never upload, publish, contact anyone or spend money.**

## Weekly review (Friday, one hour)
1. YouTube Studio > Analytics > Advanced mode. Pick the last full week, Monday to Sunday.
2. Add these columns: views, impressions, click-through rate, average view duration, average percentage viewed, watch time, subscribers, returning viewers, and estimated revenue if you have it.
3. Export > Comma-separated values, unzip it, and find `Table data.csv`.
4. `python3 tools/studio.py import "Table data.csv" --start 2027-01-11 --end 2027-01-17`
5. In `analytics/performance_tracker.csv`, type in traffic source, affiliate clicks, product visits and product sales from their own dashboards.
6. `python3 tools/studio.py weekly`, then answer the six questions in the report.

| What you see | Likely meaning | Do this |
|---|---|---|
| Under 100 views | Too little to judge | Nothing. Keep publishing |
| Shown often, rarely clicked | Title or thumbnail isn't clear | Try another concept, one change at a time |
| Clicked, then a drop in the first 30 seconds | The opening doesn't match the title | Get to the example sooner next time |
| Steady watching, few subscribers | Useful once | Point to the next question more clearly |
| Few views, many template copies | Right people, small topic | Make a follow-up. This matters more than views |
| Many views, wrong audience | Off topic | Don't repeat it |

**Never choose by views alone.** Ask first whether it reached people with uneven income, and whether they did something.

## Monthly
Copy `templates/monthly_report_template.md` into `analytics/monthly_reports/`. Stop a series after four fair attempts with no sign of the right audience. Replace forecast assumptions with measured numbers. Reread the YouTube policy pages in `research/sources.md`.
