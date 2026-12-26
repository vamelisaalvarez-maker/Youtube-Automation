# Cinematic studio

The studio turns a script into directed scenes, a timeline, a graded and mixed video, and a quality report. Open it under **Make > Cinematic studio**. It works without any paid service: graphics, camera moves on still pictures, looks, music, effects and a draft voice are made on your own machine with FFmpeg.

## From topic to video

The **Overview** shows 19 steps and what each one needs. This is the usual order:

| Tab | What you do |
| --- | --- |
| Story | Compare openings by type, and read notes on structure and pace |
| Storyboard | Let the app suggest a shot for each scene, change it, find matching footage, make a clip, preview one scene with sound, approve scenes, approve the storyboard |
| Timeline | Set how long a scene holds, how it enters, where a clip starts, what lies on top, and when graphics appear |
| Look and sound | Apply one of seven styles, then change colour, voice, music, effects, frame rate, size and format |
| Video production | Upload files, choose the shape and captions, render |
| Quality | Read the report on the finished file, and look at the moments it names |
| Shorts | Find parts that stand alone and start a Short from one |
| Costs | See what was spent, set limits, settle unclear requests |
| References | Describe people, places and things that must stay the same |

Changing what a scene says needs a new fact check and script approval. Changing a shot removes that storyboard approval. Changing a file, layer or graphic needs a new render.

## What a render does

- **Size:** 1920×1080 or 3840×2160, and 1080×1920 for Shorts. 24, 25, 30 or 60 frames a second. H.264 or H.265.
- **Colour:** Rec.709. Phone HDR clips are converted first. Six looks, with adjustable strength, and a different look for any scene. Graphics are never graded, so your brand colours stay exact.
- **Camera:** eased moves on still pictures, chosen from the shot direction.
- **Shape:** a wide stock or AI photo fills a Short if that enlarges it at most 1.5 times. Other wide footage, and everything you upload, is shown whole on a blurred copy until you choose **Keep in view** on the timeline.
- **Graphics:** title, bullets, big number, quote, steps, comparison, bar chart, timeline and process cards, plus lower thirds, keywords and more on top of footage. They appear when the narrator says the words.
- **Sound:** speech cleaning, even volume, music that drops under speech, effects, and loudness at YouTube's level of -14 LUFS.
- Each scene is encoded once at high quality and the finished video once more. Nothing else recompresses it.

**4K doesn't add detail.** Only graphics, and footage that is already 4K, gain from it. The quality report names every scene whose source was enlarged.

## What a machine needs

| Export | Advice |
| --- | --- |
| 1080p, 30 frames | 2 cores and 4 GB of memory |
| 4K or H.265 | 4 or more cores and 8 GB of memory, or patience |

Measured on a 4-core cloud machine with 24 frames a second: a 30-second video at 1080p in H.264 took 75 seconds. A 6-second scene at 4K in H.265 took 82 seconds and about 2.5 GB of memory. An ordinary eight-minute video therefore takes roughly 20 minutes at 1080p, and hours at 4K in H.265.

Rendering uses the fonts in `assets/fonts` (SIL Open Font License). Nothing has to be installed for them.

## AI video clips

All of this is optional. Keys go under **Settings and integrations**, never in the code.

| Generator | Price setting to start with | Output | Where the price comes from | Commercial use |
| --- | --- | --- | --- | --- |
| Local animation | Free | 1080p abstract backdrop | Your machine | Yes |
| Practice generator | Free | Stamped SIMULATED | Your machine | **No.** The policy check blocks it |
| Runway Gen-4.5 | $0.12 a second | 720p, 2 to 10 s | Runway's developer kit | Runway's help centre says yes |
| Runway Gen-4 Turbo | $0.05 a second | 720p, needs a picture | Runway's developer kit | Same |
| Google Veo 3.1 | $0.40 a second | 1080p, 8 s | **Second-hand sources.** Compare with [Google's page](https://ai.google.dev/gemini-api/docs/pricing) | Google claims no ownership. Clips carry an invisible SynthID mark |
| Google Veo 3.1 Fast | $0.12 a second | 1080p, 8 s | Second-hand, as above | Same |
| Google Veo 3.1 Lite | $0.08 a second | 1080p, 8 s | Second-hand, as above | Same |
| Kling 3.0 Turbo | $0.14 a second | 1080p, 3 to 15 s | [Kling's price page](https://kling.ai/document-api/pricing/base/video) | **Not confirmed.** Read their API terms first |

Prices were read on 26 December 2026. They are settings, not live figures: change them under **Settings > App settings > Generator prices**. A subscription to a provider's website usually doesn't include API use.

No real account was used to build these adapters. They were tested against the documented request and reply formats. Make one short clip first and compare the bill.

### Keys

| Service | Setting or `.env` name | Get it at |
| --- | --- | --- |
| Runway | `RUNWAYML_API_SECRET` | <https://dev.runwayml.com>, credits paid in advance |
| Google Veo | `GEMINI_API_KEY` | <https://aistudio.google.com/apikey>, on a project with billing |
| Kling | `KLING_API_KEY` | <https://kling.ai/document-api> |
| Natural voice | `ELEVENLABS_API_KEY` | <https://elevenlabs.io>, a paid plan for commercial use |
| AI images | `OPENAI_API_KEY` | <https://platform.openai.com> |
| Stock footage | `PEXELS_API_KEY` | <https://www.pexels.com/api/>, free |

If your server restricts outgoing traffic, allow `api.dev.runwayml.com`, `generativelanguage.googleapis.com` and `api-singapore.klingai.com`, plus the download addresses these services return.

## How money is protected

- No workflow or schedule starts a paid clip or image. A person presses a button that shows the price.
- Paid clips stay locked until you approve the storyboard. You can allow small ones earlier under Costs.
- The starting limits are $10 a month over all channels, $5 a video, 10 clips and 30 images a day. Anything above $2 needs an owner.
- The amount is reserved before the request is sent, so two people can't overspend together.
- A request is sent once. If the answer gets lost, the app counts it as possibly paid, doesn't repeat it, and asks you to look at the provider's dashboard.
- An identical request returns the file you already have, unless you tick **Make another take**.
- AI voice lines are kept and reused until the words, voice or style change. Pressing Render, or previewing a scene, buys any missing ElevenLabs lines within the same limits.

Claude's writing is billed separately. Settings shows an estimate.

## Quality report

It reads the finished file from start to end: damaged frames, size, frame rate, colour, length, sync, loudness, clipping, silence, black or frozen parts, flicker, blur, exposure, caption speed, text amount and contrast, repeated clips, enlarged sources, and AI clips someone should inspect.

A report can say **No problems found**. It never approves a video. Whether the content is true, useful and well paced is for you to judge. A failed report blocks publishing until you fix it or render again.

## Not included

- **AI upscaling.** No integration is built in. Replace the source, or upscale it elsewhere and upload the result.
- **Maps.** Upload one whose licence allows video use.
- **Object tracking and masks.** Use an editor such as DaVinci Resolve and upload the clip.
- **Copying a voice or a real person's likeness.**

## Troubleshooting

| You see | Do this |
| --- | --- |
| Paid clips are locked | Approve the storyboard |
| "Is left of this month's" limit | Raise it under Costs, or use stock or the local animation |
| A clip says "No clear answer" | Look at the provider's dashboard, then press **It was charged** or **Not charged** |
| A clip is still being made after a long wait | Press **Check again**. It asks about the same request and costs nothing |
| "Now costs" another price | A price setting changed. Read the new amount and try again |
| Footage search finds nothing | Describe visible things under Direction. Openverse limits searches without a key, so try later or add a Pexels key |
| The worker stops during a 4K render | Out of memory. Export at 1080p, set `WORKER_CONCURRENCY=1`, or add memory |
| Quality says the source is low resolution | Use a larger original. Enlarging adds no detail |
| The voice sounds robotic | That is the free draft voice. Upload recordings or connect ElevenLabs |
