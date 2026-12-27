# Production status

As of 27 December 2026.

## Finished

Ten Shorts, rendered and checked. All are 1080 x 1920, 30 frames a second, H.264, 22 to 29 seconds, with captions on screen and as a file.

| Short | Length | Folder in `final-videos/` |
|---|---|---|
| S01: Do All the Planets Really Fit Between Earth and the Moon? | 28 s | `S01-planets-between-earth-and-moon` |
| S02: All the Gold Ever Mined Fits in One Cube | 25 s | `S02-all-the-gold-in-one-cube` |
| S03: How Tall Is a Trillion Dollars? | 22 s | `S03-how-tall-is-a-trillion-dollars` |
| S04: Drop a Steel Ball Into the Deepest Ocean. How Long Does It Fall? | 29 s | `S04-steel-ball-deepest-ocean` |
| S05: This Is the Speed of Light, in Real Time | 26 s | `S05-speed-of-light-real-time` |
| S06: All the Water on Earth, in One Ball | 26 s | `S06-all-earths-water-in-one-ball` |
| S07: Saturn's Rings Are Thinner Than Paper (For Their Size) | 26 s | `S07-saturns-rings-thinner-than-paper` |
| S08: This Ball Weighs More Than the Sun | 26 s | `S08-ball-heavier-than-the-sun` |
| S09: The Deepest Hole Ever Dug Is This Narrow | 29 s | `S09-deepest-hole-ever-drilled` |
| S10: Every Human Alive, in One Ball | 25 s | `S10-every-human-in-one-ball` |

Every folder holds the video, cover, captions, script and storyboard, upload sheet, metadata, sources and licenses, and the quality report.

**What was checked on each one:** size, frame rate, every frame decodes, no black or frozen picture, no dead air, loudness, captions match the script, and a second program listened to the finished sound and understood the words. I also looked at 20 frames from each video. I cannot hear, so please listen to one before you approve them.

## The other deliverables

| Deliverable | Where |
|---|---|
| Niche research, 13 niches scored | `research/niche_research.md` |
| Competitor research, 20 channels measured | `research/competitor_research.md` |
| Channel strategy, name, description | `channel-strategy/channel_strategy.md` |
| Logo, banner, profile picture, watermark, guide | `brand-assets/` |
| 101 scored ideas | `research/backlog.csv` |
| 10 scripts and storyboards | `storyboards/` |
| Voice, music, captions, covers | `voiceovers/`, `music-and-sound-effects/`, `captions/`, `thumbnails/` |
| 30-day calendar, 37 slots, 14 in week one | `content-calendar/30_day_calendar.csv` |
| Upload text for every Short | `publishing-metadata/` |
| Income plan, forecast, products, affiliates | `monetization/roadmap.md`, `monetization/forecast.csv` |
| Media kit, sponsor list, emails | `monetization/sponsorship.md` |
| Rules and licenses | `documentation/COMPLIANCE.md`, `documentation/ASSET_LICENSES.md` |
| Fact checks with sources | `research/fact_checks.md` |
| Automation, approval gate, logs | `automation/`, explained in `documentation/HOW_TO.md` |
| Dashboard and weekly reports | `analytics/`, empty until there is real data |

## Not done

| What | Why |
|---|---|
| Nothing is published or uploaded | No YouTube channel is connected, and it needs your yes |
| Private upload script never ran for real | Same reason. Its safety checks are tested |
| 27 calendar slots have an idea but no video | Slots without a finished video say "planned, not made" |
| Search volume was not measured | vidIQ had 1 credit left |
| No product, affiliate account or sponsor contact exists | Each needs you |
| No trademark check on the name Scalebar | Needs a proper search |

## Services checked

| Service | State on 27 December 2026 |
|---|---|
| YouTube | Not connected |
| vidIQ | 1 credit, no channel connected |
| ElevenLabs | Free plan, which does not allow commercial use. Not used |
| Higgsfield, OpenArt | Almost no credits. Not used |
| Buffer | Connected, 3 of 3 channel spots used, none is YouTube |

## What only you can do

1. **Watch the ten Shorts** and tell me which to change.
2. **Create the channel.** Name, description and art are ready. Check that `@scalebarshow` is still free.
3. **Upload as Private**, using `PUBLISH_ME.md` in each folder, then schedule.
4. **Move the calendar** if you do not start on 4 January 2027: `python3 automation/backlog.py --start 2027-01-11`, then `python3 automation/package.py S01 S02 S03 S04 S05 S06 S07 S08 S09 S10`
5. **Export the numbers** every Monday so the next videos follow what worked.

## Next cycle

1. Publish the ten first. Do not make ten more before you see numbers.
2. Make the four Shorts that fill week one: A Billion Seconds Ago, How Fast Is Earth Moving Right Now?, Does the Moon Fit Inside the Pacific?, The Moon Is Much Farther Than You Draw It. All reuse scenes we have.
3. After five Shorts pass 500 views, compare series and make two sequels to the best one.
4. If fewer than 60% stay on a Short, rebuild its first two seconds and publish it as a new idea later.
5. In month four, join the winning series into one long video. That is where the money and the watch hours are.
6. If posting daily makes the videos feel alike, drop to three a week.
