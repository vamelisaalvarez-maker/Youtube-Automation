# Rules this channel follows

Checked on YouTube's help pages on 27 December 2026. Not legal advice.

| Topic | Rule | What we do |
|---|---|---|
| AI label | [Required](https://support.google.com/youtube/answer/14328491) for realistic AI content: real people, real events or scenes that look real. Not for animation | We set **No**. The scenes are clearly animation. The description still says the voice is synthetic. If you prefer to be extra careful, set Yes. YouTube says the label does not limit reach or income |
| AI music | A label is needed when AI-generated music is a main focus | Our music is background, made by our own synthesizer script |
| Original content | [Mass-produced or repetitive content](https://support.google.com/youtube/answer/1311392) cannot earn | New scene, new question and new structure for every Short. Stop if two in a row feel the same |
| Advice from AI voices | AI personas giving finance, health or legal advice cannot earn | We never give any. Money is only a size topic |
| Made for kids | Set it by who the video is for | **No**. General audience, adult pace and topics. If comments show mostly young children, review this |
| Copyright | Use only what you own or have a license for | Everything is listed in `ASSET_LICENSES.md` |
| Voice | No cloning | Kokoro's stock voice, Apache 2.0 |
| Paid promotion | Must be declared | YouTube setting plus a line on screen |
| Fake engagement | Forbidden | Never |

## Before every upload

- [ ] `qa_report.json` says passed
- [ ] You watched it once with sound and once without
- [ ] Each number has a source in the description
- [ ] The badge on every shot is true
- [ ] Image credits are in the description
- [ ] Approved with `publish.py approve`

## If someone claims copyright

Do not delete the video. Open the claim in Studio, compare it with `ASSET_LICENSES.md`, and dispute only if the asset is on the list.
