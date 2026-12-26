# Channel desk

A self-hosted workspace for running a YouTube channel: research a niche, plan, write, check facts, render video, make thumbnails, get an explicit approval, publish, and learn from the results.

It drafts and prepares. **You decide.** Nothing is uploaded or scheduled until an owner approves that exact version, and any later edit cancels the approval.

It works without any account or key. Whatever it can't really do yet is marked **Simulated** or **Not connected**, and simulated figures are never mixed with live ones. It makes no promises about views, subscribers, income or acceptance into YouTube's partner program.

- [Set it up on your computer](#set-it-up-on-your-computer)
- [Connect services](#connect-services)
- [What it costs](#what-it-costs)
- [Everyday use](#everyday-use)
- [What it doesn't do](#what-it-doesnt-do)
- [Troubleshooting](#troubleshooting)
- More: [cinematic studio](docs/STUDIO.md), [architecture and database](docs/ARCHITECTURE.md), [integrations](docs/INTEGRATIONS.md), [deployment and backups](docs/DEPLOYMENT.md), [security](docs/SECURITY.md), [testing](docs/TESTING.md), [roadmap](docs/ROADMAP.md)

## Set it up on your computer

You need [Node.js 22 or newer](https://nodejs.org), [PostgreSQL 16](https://www.postgresql.org/download/) and FFmpeg.

| System | Install FFmpeg and PostgreSQL |
| --- | --- |
| Ubuntu, Debian | `sudo apt install ffmpeg fonts-dejavu-core postgresql` |
| macOS | `brew install ffmpeg postgresql@16` |
| Windows | Use WSL with Ubuntu, then follow the Ubuntu line |

FFmpeg must include `libass` for captions and `flite` for the free draft voice. Ubuntu's does. Settings has a **Test** button that tells you what is missing. Without `flite`, record your own voice or connect ElevenLabs.

**1. Install and create the settings file**

```bash
npm ci
```

```bash
cp .env.example .env
```

**2. Create the database**

```bash
sudo -u postgres psql -c "create role yta login password 'yta'" -c "create database youtube_automation owner yta"
```

**3. Fill in `.env`**

| Variable | Needed | What it is |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Where PostgreSQL is |
| `ENCRYPTION_KEY` | Yes | Protects saved keys. Create it with `openssl rand -base64 32` and keep a copy somewhere safe |
| `APP_URL` | Yes | The address you open, such as `http://localhost:3000` |
| `SETUP_TOKEN` | In production | A secret you type once to create the first account |
| `STORAGE_DIR` | No | Folder for media, `./storage` by default |
| `S3_*` | No | Store media in S3-compatible storage instead |
| `WORKER_CONCURRENCY` | No | How many jobs run at once, 2 by default |
| `ANTHROPIC_API_KEY` and others | No | You can enter keys in the app instead. A value here wins |

**4. Create the tables, build and start**

```bash
npm run db:migrate
```

```bash
npm run build
```

```bash
npm run start:all
```

Open <http://localhost:3000> and create the owner account. `start:all` runs the website and the background worker together. The worker does the drafting, rendering and uploading, so without it those jobs wait.

To look around with made-up data first, add the demo channel. It is labelled as a demo on every page and can't publish.

```bash
npm run seed:demo
```

## Connect services

Everything is optional and entered under **Settings and integrations**. Each service has a **Test** button.

### AI writing: Anthropic Claude

Used for research, ideas, scripts, fact checks, titles and reports. Without it you get placeholder drafts marked Simulated, and you can write everything yourself.

1. Create an API key in the [Claude Console](https://platform.claude.com) and add credit.
2. Set a monthly spending limit there.
3. Paste the key in Settings and press **Test**.

Things to know:

- The model is a setting. The default needs an organization that allows 30-day data retention. If yours has zero data retention, choose another model under App settings.
- If the model declines a request, Anthropic's server retries it on a fallback model. If that also declines, you see the reason instead of an empty draft.
- For developers working on the AI code from a terminal: `ant auth login   # or set ANTHROPIC_API_KEY` ([ant CLI](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart)). The app itself uses only the key from Settings or `.env`.

### YouTube research: a YouTube Data API key

1. Open the [Google Cloud console](https://console.cloud.google.com) and create a project.
2. Under **APIs & Services > Library**, enable **YouTube Data API v3**.
3. Under **Credentials**, create an **API key**. Restrict it to that API.
4. Paste it in Settings.

### Uploads and analytics: Google sign-in

1. In the same project, also enable **YouTube Analytics API**.
2. Set up the **OAuth consent screen** (Google Auth Platform). Choose External and add your own Google account as a test user.
3. Create an **OAuth client ID** of type **Web application**. As the authorized redirect URI, enter your `APP_URL` followed by `/api/youtube/callback`, for example `http://localhost:3000/api/youtube/callback`. It has to match exactly.
4. Paste the client ID and secret in Settings, then press **Connect YouTube** and choose the channel.

> **Two Google limits you will meet**
>
> - Videos uploaded through a Google project that hasn't passed [YouTube's API audit](https://support.google.com/youtube/contact/yt_api_form) stay **private**. Until then, use **Download package** and upload in YouTube Studio. The package holds the video, captions, thumbnail and text.
> - While the consent screen is in **Testing**, Google ends the connection after seven days. Reconnect, or publish the consent screen.

### Voice, pictures, stock footage, other tools

ElevenLabs (natural voices), OpenAI Images (illustrations), Pexels (stock), Openverse (open-licence photos, no key) and a webhook for Zapier, Make or an email tool. Details and limits are in [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md).

## What it costs

The app has no fee. These are the possible costs. Check each provider's current price page before you rely on it.

| Item | Cost |
| --- | --- |
| YouTube APIs, Pexels, Openverse, FFmpeg | Free, within daily limits |
| Anthropic Claude | Pay per use. Settings shows the tokens used and an estimate for this month |
| ElevenLabs | Free tier. **Commercial use needs a paid plan** |
| OpenAI Images | Pay per picture |
| AI video clips: Runway, Google Veo, Kling | Pay per second, about $0.05 to $0.40. Optional, and limited to $10 a month until you change it. [Details](docs/STUDIO.md#ai-video-clips) |
| Server | From nothing on your own computer to the price of a small virtual server. Rendering needs CPU: 2 cores and 4 GB of memory is a sensible minimum |
| Object storage, domain | Optional |

Scheduled workflows use AI credit each time they run. All of them are off until you turn them on.

## Everyday use

1. **Niche research.** Compare options on twelve criteria and approve one. Each score says whether it is measured, estimated or simulated.
2. **Content ideas** and **calendar.** Generate or write ideas, approve the good ones, plan 30, 60 or 90 days.
3. **Scriptwriter.** Generate a scene-by-scene draft or write your own. Add what only you can say, run the fact check, deal with each open claim, approve.
4. **Cinematic studio.** Choose an opening, direct each scene, approve the storyboard, arrange the timeline, set the look and sound. [How it works](docs/STUDIO.md)
5. **Video production.** Give scenes your own files, licensed stock or built-in graphics. Every file needs a stated licence. Render, then read the quality report in the studio.
6. **Thumbnail studio** and **SEO optimizer.**
7. **Publishing manager.** Run the policy check, read it, approve. Then upload, schedule, or download the package.
8. **Analytics, reports, monetization.** See what happened and record what you really earned.

Owners can do everything. Editors prepare, but can't approve or publish. Viewers only read.

## What it doesn't do

- Upload without approval, buy views, automate comments or fake engagement. There is no code for any of these.
- Copy other channels. Competitor data comes only from YouTube's official API or your own notes.
- Promise that a video looks or performs like someone else's. The quality report finds technical faults, and you judge the rest.
- Clone voices. It lists the voices in your ElevenLabs account, and you confirm that you may use them.
- Connect directly to Canva, Descript, affiliate networks, payment or email services. Upload files made elsewhere, use the tracked links, or use the webhook.
- Show impressions, click-through rate or returning viewers live. YouTube's API doesn't offer them. Import the CSV export from YouTube Studio for the first two.
- Judge the law. The policy check helps you notice problems. It isn't legal advice or a guarantee.

## Troubleshooting

| You see | Do this |
| --- | --- |
| "Worker offline", or jobs stay queued | Start it with `npm run worker`, or use `npm run start:all` |
| `redirect_uri_mismatch` from Google | The redirect URI must equal `APP_URL` + `/api/youtube/callback`, including `http` or `https` |
| "Authentication required" for YouTube | Press Connect again. In Testing mode Google ends access every seven days |
| Uploaded video stays private | Your Google project isn't audited yet. See the note above |
| "Today's YouTube API limit is used up" | It resets at midnight Pacific Time. Raise the limit in App settings only if Google raised yours |
| Paid clips are locked, a clip has no clear answer, or a 4K render stops | See [studio troubleshooting](docs/STUDIO.md#troubleshooting) |
| Render fails, mentions `flite` or `ass` | Your FFmpeg lacks them. Press Test next to FFmpeg, then install Ubuntu's build or use Docker |
| Saved keys can't be read | `ENCRYPTION_KEY` changed. Put the old one back, or enter the keys again |
| Forgot the owner password | On the server: `npm run user:password -- you@example.com` |
| "Approve for publishing" is off | Read the reasons beside it: missing video, thumbnail or details, a blocking policy point, or an outdated check |
| Tests refuse to start | They wipe their database, so its name must contain `test` |

## Develop

```bash
npm run dev:all
```

`npm run typecheck`, `npm run lint`, `npm test` and `npm run e2e` are explained in [docs/TESTING.md](docs/TESTING.md).
