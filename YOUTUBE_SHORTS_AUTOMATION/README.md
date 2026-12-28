# YouTube Shorts production

Makes finished vertical Shorts from a script, on your own machine, with no paid service: voice, 3D animation, captions, music, sound and checks.

**Open `dashboard/index.html`** for the videos, calendar, ideas and results.

## What is here
| Folder | Holds |
| --- | --- |
| `channels/channel_01_virtuverse/` | Research, calendar, scripts, storyboards, captions, covers, rights register, upload records, analytics |
| `rendering/` | The miniature-world kit, one scene file per video, and the renderer |
| `automation/` | Voice, music and sound, QA, upload ledger, idea and calendar builder |
| `reports/` | Audit, monetization, compliance and QA results |

Finished MP4s, voice files and music are not in Git, because this repository is public. Make them again with the steps below, or keep the copies you were sent.

**Relation to Channel desk.** The app in this repository already does approval, resumable YouTube upload, scheduling and analytics. Use it for those once your Google sign-in keys are set up. This folder only adds the 3D Shorts. `youtube-business/` is a separate plan and was not changed.

## Make a video
You need Node 22, Python 3.11 or newer, FFmpeg and Chromium for Playwright.

```bash
python3 -m venv .venv && .venv/bin/pip install kokoro-onnx faster-whisper soundfile scipy numpy
```
```bash
npm install --prefix rendering && npm install --prefix rendering --no-save playwright && npx --prefix rendering playwright install chromium
```
Download `kokoro-v1.0.onnx` and `voices-v1.0.bin` from the kokoro-onnx releases on GitHub into `models/`.

| Step | Command |
| --- | --- |
| 1. Voice and word timing | `.venv/bin/python automation/voice.py V01` |
| 2. Look at single frames | `node rendering/render.mjs V01 stills auto 12` |
| 3. Render the picture | `node rendering/render.mjs V01 video` |
| 4. Music, sound, final file | `.venv/bin/python automation/audio.py V01 work mux` |
| 5. Check the file | `.venv/bin/python automation/qa.py V01` |
| 6. Rebuild the dashboard | `python3 dashboard/build.py` |

Step 3 took about 30 to 40 minutes per video on 4 processor cores. It works in 5-second pieces: delete a piece from `work/` to redo only that part.

**A new video:** add its lines to `scripts/scripts.json`, copy a scene file to `rendering/scenes/V04.js`, and build a new set. Don't reuse a set with new words: YouTube won't pay for videos that look made from a template.

## Upload
Always private first. Nothing here can publish.

1. `python3 automation/ledger.py check V01` stops a duplicate, or a file that has not passed its check.
2. Upload as **Private** with Channel desk, or in YouTube Studio, with the text in `scripts/metadata.json`.
3. `python3 automation/ledger.py uploaded V01 --id <id> --privacy private` records it, only with a real YouTube ID.
4. In Studio set Made for kids: No, and AI use: No (reasons in `reports/compliance.md`).
5. Watch it on your phone. Then publish it yourself.

## Not included
- No automatic publishing, and no promise of views or income.
- Scores in the idea list are judgement, not measured demand.
