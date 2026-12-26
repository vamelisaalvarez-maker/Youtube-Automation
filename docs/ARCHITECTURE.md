# Architecture and database

```
Browser ──> Next.js website (pages, server actions, /api)  ──┐
                                                             ├── PostgreSQL: data, sessions, job queue
            Worker (drafting, rendering, uploads, schedules) ─┘
                     │                        └── Media: local folder or S3-compatible storage
                     └── Claude, YouTube, ElevenLabs, OpenAI Images, Runway, Veo, Kling, Pexels, Openverse, webhook
```

One codebase, two processes. The website answers quickly and only queues slow work. The worker does it and can be stopped, restarted or duplicated without losing jobs.

## Folders

| Path | Holds |
| --- | --- |
| `src/app` | Pages, `actions.ts` (every change a user can make), `/api` routes |
| `src/components` | Shared interface parts |
| `src/services` | The rules: approvals, scoring, compliance, money, workflows |
| `src/services/render` | Script to video: timing, camera, looks, graphics, sound mix, captions, FFmpeg |
| `src/services/studio` | Direction, storyboard, spending, AI clips, footage matching, quality report, Shorts, lessons |
| `src/providers` | One adapter for each outside service. Replace one without touching the rest |
| `src/jobs`, `src/worker` | Queue and worker |
| `src/db`, `drizzle` | Schema and migrations |

## Decisions

- **PostgreSQL is also the queue.** One service fewer to run and pay for. Jobs are claimed with `FOR UPDATE SKIP LOCKED`, renewed by a heartbeat, retried with growing delays and recovered if a worker dies.
- **Provenance is data.** Generated or fetched records carry `live`, `estimate`, `simulated` or `manual`, and the interface shows it. If a connected service fails you get the error, never a simulated substitute.
- **Approval is tied to content.** Approving stores a hash of the video, thumbnail and details. Uploading recomputes it, and a difference stops the upload.
- **An interrupted upload continues where it stopped.** Retries use the same YouTube upload session, so they don't create a second copy. A problem with the thumbnail or captions is reported and never causes the video to be uploaded again.
- **A paid request has a row before it is sent.** `generations` reserves the amount in a locked transaction, stores the provider's job number, and is settled afterwards. A crash after sending leaves the state "unknown", which counts as spent and is never repeated.
- **The storyboard approval is a hash of the words and shots,** so attaching a file keeps it and changing a shot voids it.
- **Money is stored in minor units** with the exchange rate of that day, so past totals don't move.

## Life of a video

`idea > researching > script_draft > script_approved > production > video_ready > awaiting_review > approved > scheduled > published > performance_review`

Changing something approved sends the video back to the right earlier stage.

## Database

41 tables, defined in `src/db/schema.ts`. Everything about a channel belongs to it through `channel_id` and every query filters on it.

| Area | Tables |
| --- | --- |
| People and app | `users`, `sessions`, `rate_limits`, `settings`, `credentials` (encrypted) |
| Channel | `channels`, `youtube_connections` (encrypted tokens) |
| Research | `niches`, `competitors`, `competitor_videos`, `reports` |
| Making | `content_items`, `scripts` (versions), `assets` (with licence), `generations` (paid requests), `visual_references`, `renders` (with quality report), `thumbnails`, `video_metadata` |
| Publishing | `compliance_checks`, `approvals`, `publications`, `policy_snapshots` |
| Results | `yt_videos`, `video_metrics_daily`, `channel_metrics_daily`, `traffic_sources_daily` |
| Money | `transactions`, `affiliate_links`, `item_affiliates`, `affiliate_clicks`, `sponsors`, `offers`, `leads` |
| Running | `jobs`, `schedules`, `activity_log`, `notifications`, `launch_tasks`, `api_usage`, `llm_usage` |

To change it, edit the schema, run `npm run db:generate`, read the SQL it wrote, then `npm run db:migrate`.
