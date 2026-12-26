# L01 recording and editing

## Record
1. Use **your own voice**. YouTube doesn't allow channels that use AI personas for financial guidance to monetize, so a synthetic presenter is a poor choice for this topic. Cloning your own voice is allowed without a label, but a real recording is safer here.
2. Record in a small room with soft furnishings, mouth 15 to 20 cm from the microphone. A phone or headset works to begin with.
3. Read from `production/voiceovers/L01-voiceover.txt`. Change any line you wouldn't say. Record each section twice.
4. Record the screen in OBS at 1920 × 1080 in a **clean browser profile**. Nothing personal should show: no account picture, bookmarks, file names or real client figures.
5. Set sheet zoom to 150% or more. Type at a normal speed and speed it up later.

## Edit (DaVinci Resolve, free version)
1. Lay down the whole voice track first. Remove long pauses and repeated takes, but keep breaths.
2. Add scenes from `production/storyboards/L01-storyboard.md`.
3. Cut or move something when the idea changes, not on a timer. Leave formulas on screen for at least 2 seconds.
4. Text: Inter Bold, minimum 48 px at 1080p, inside the central 90% of the frame.
5. Voice around −14 LUFS overall, true peak under −1 dB. Music about 25 dB lower, and none during scenes 1, 2 and 17.
6. Export H.264, 1080p, 30 fps, about 12 Mbps, AAC 320 kbps.

## Captions
1. `python3 tools/studio.py captions L01` writes a draft with estimated timing.
2. Fix it against the finished audio, or paste the script into YouTube Studio's subtitle editor and let it set the timing.
3. Check every number.

## Watch before you call it finished
- Once with the sound off: does each number still make sense?
- Once on a phone: can you read every cell?
- Once with the planner open: does each spoken figure match?
