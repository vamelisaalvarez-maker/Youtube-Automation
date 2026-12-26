# Testing

| Command | Checks | Needs |
| --- | --- | --- |
| `npm run typecheck`, `npm run lint` | Types and code rules | |
| `npm test` | Rules, database, API adapters, jobs, real renders | PostgreSQL database `yta_test`, FFmpeg |
| `npm run build` then `npm run e2e` | The whole app in a browser | Database `yta_e2e`, Chromium |

**Both test databases are wiped on every run.** The names must contain `test` or `e2e`. Create them once:

```bash
sudo -u postgres psql -c "create database yta_test owner yta" -c "create database yta_e2e owner yta"
```

Tests never use your keys: they are removed before anything runs.

## What the browser tests cover

- **setup**: a new installation is protected, a wrong setup code is refused, the owner is created.
- **journey**: niche research, ideas, calendar, script, fact check, storyboard, a free clip, timeline, look, upload with licence, final render, quality report, thumbnail, details, policy check, approval, practice run and download package. It also proves that nothing can be exported before approval, that an edit cancels approval, and that an editor can't publish.
- **business**: revenue in PHP converted to USD, tracked affiliate link, sponsor, public offer page, launch plan, schedule.
- **pages**: 28 views at desktop, tablet and phone size, each checked for sideways overflow, browser errors and WCAG 2.1 AA rules (axe).

## Not covered

- Live calls to Claude, YouTube, ElevenLabs, OpenAI, Runway, Google Veo, Kling, Pexels, Openverse and Frankfurter. Before relying on them, press Test in Settings, then upload one video as private.
- Screen readers used by a person, and browsers other than Chromium.
- Load with many users. It is built for one person or a small team.

The unit tests include every spending limit, one-request-only behaviour after a crash or lost answer, each generator's documented request format, and a file with planted faults that the quality report has to find.
