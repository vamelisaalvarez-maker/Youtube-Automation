# How to run the studio

## One-time setup (about 1 GB, free)

You need Python 3, Node 20 or newer, ffmpeg and Playwright's Chromium.

```bash
bash automation/setup_assets.sh
```

A normal computer renders with its own graphics card. If the picture stays black, set `CHROMIUM_WEBGL_RENDERER` to your setup or run it in the cloud session that made these.

## Make a Short

1. Pick an idea from `research/backlog.csv`. Refresh what competitors do with `python3 automation/competitor_feeds.py`.
2. Check the numbers. Add a `claim(...)` line for each one in `automation/facts.py`.
3. Add the script to `scripts/batch1.json`. Write `{22.5|twenty two and a half}` when the screen and the voice differ.
4. Add title, description, sources and shots to `automation/catalog.py`.
5. Write the scene in `automation/engine/scenes/`. Copy the closest existing one and change the idea, not just the words.
6. Look at single frames:

```bash
node automation/engine/render.cjs S11 --stills 1,8,15
```

7. Make the whole thing:

```bash
automation/.venv/bin/python automation/studio.py make S11
```

It stops at the first problem and writes every step to `automation/logs/pipeline.jsonl`. To redo from one step on, add `--from sound` (or `voice`, `picture`, `build`, `package`, `quality`).

If you add a video, also add it to the calendar list in `automation/backlog.py`.

## Approve

Watch the video first. Approval is tied to the exact file, so any change needs a new approval.

```bash
python3 automation/publish.py approve S01 --by "Your name"
```

## Publish

**By hand (recommended).** Open `PUBLISH_ME.md` in the video's folder and copy it into YouTube Studio. Upload as Private, check it, then schedule.

**By script.** `publish.py upload S01` uploads as Private with captions. It cannot make a video public. It has never been run against a real account, because no channel is connected.

It needs three values from your own Google Cloud project, set as environment variables and never saved in a file here:

1. In Google Cloud, create a project and turn on YouTube Data API v3.
2. Create an OAuth client of type Desktop app.
3. Sign in once with the scope `https://www.googleapis.com/auth/youtube.force-ssl` to get a refresh token.
4. Set `YT_CLIENT_ID`, `YT_CLIENT_SECRET` and `YT_REFRESH_TOKEN`.

> Test with one video first. Google has long [locked uploads from unaudited API projects to private](https://developers.google.com/youtube/v3/docs/videos/insert). One guide says that ended in November 2026, others disagree, and I could not confirm it. Uploading by hand avoids the question.

## Every Monday

1. In YouTube Studio open Analytics, Advanced mode, last 7 days, Content tab. Add the columns you want and export as CSV.
2. Run:

```bash
python3 automation/analytics.py import export.csv --date 2027-01-11
```

3. Read `analytics/reports/` and open `analytics/dashboard.html`. Follow its advice for at most two changes a week, so you can tell what worked.

## Check the system

```bash
python3 automation/test_studio.py
```
