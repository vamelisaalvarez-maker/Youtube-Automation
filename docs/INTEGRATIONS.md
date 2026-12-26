# Integrations

"Verified" says what has been tried. No real account was available while this was built, so the adapters were tested against recorded shapes of each API, not the live services. Use **Test** in Settings after adding a key, and try one private upload before relying on publishing.

| Service | Used for | Price | Without it | Verified |
| --- | --- | --- | --- | --- |
| Anthropic Claude | Research, ideas, scripts, fact checks, details, reports | Paid per use | Placeholders marked Simulated | Mocked replies |
| YouTube Data API key | Demand evidence, competitors, viewer questions | Free, limited | Those parts unavailable | Mocked replies |
| Google OAuth (Data + Analytics API) | Upload, schedule, captions, thumbnail, own statistics | Free, limited | Download the package; import CSV | Mocked replies |
| ElevenLabs | Voice with exact caption timing | Free tier; commercial use paid | Robotic local voice or your recording | Mocked replies |
| OpenAI Images | Illustrations | Paid per image | Built-in graphics, stock, uploads | Mocked replies |
| Runway | AI video clips | Paid per second | Stock, uploads, local animation | Mocked replies |
| Google Veo | AI video clips | Paid per second | Same | Mocked replies |
| Kling | AI video clips | Paid per second | Same | Mocked replies |
| Pexels | Stock photos and video | Free | Openverse or your own footage | Mocked replies |
| Openverse | Open-licence photos with attribution | Free, no key | Other sources | Mocked replies |
| Frankfurter | Exchange rates, on request | Free, no key | Type the rate | Mocked replies |
| Webhook | Sends leads, publishing events and reports to Zapier, Make or an email tool | Free here | Notices stay in the app | Not tried with a real receiver |
| FFmpeg | Rendering, captions, local voice | Free | No rendering | Real renders |

## YouTube limits, as built in

100 searches, 100 uploads and 10,000 other units a day, reset at midnight Pacific Time. The app counts its own use and stops before the limit. If Google gave your project other limits, change them under App settings.

Permissions requested: `youtube.readonly`, `youtube.upload`, `youtube.force-ssl` (needed for captions) and `yt-analytics.readonly`. Disconnecting revokes them.

## Webhook

Requests are JSON with `event`, `at` and `data`. They aren't signed, so treat the address as a secret: Zapier and Make give you a long random one. Only an owner can set it. Lead events contain the visitor's name and email.

## Not connected directly

| Tool | Instead |
| --- | --- |
| Other AI video generators, AI upscaling, maps, Descript, Canva | Make the file there and upload it with its licence |
| Affiliate networks | Paste your link. The app gives a tracked short link and counts clicks. Record commissions by hand |
| Email and payment services | Use the webhook, or link to your shop from an offer page |

## Add a provider

Write an adapter in `src/providers`, add it to `integrations.ts` with its price note and what happens without it, and call it from the service. Throw `NotConfiguredError` when the key is missing. Never return invented data.

A video generator goes in `src/providers/video`. It has two functions: `submit`, which is called once for each paid request, and `poll`, which can be repeated safely. Say in `rights` what its terms allow, add its price to `src/lib/settings.ts`, and its documented request format to `tests/studio.test.ts`. Prices, limits and keys are explained in [STUDIO.md](STUDIO.md).
