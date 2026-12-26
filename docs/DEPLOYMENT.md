# Deployment and backups

The app needs a machine that runs continuously, because the worker renders video. Serverless hosts such as Vercel can run the website part, but not the worker.

## One server with Docker

Use a server with at least 2 CPU cores, 4 GB of memory and 40 GB of disk. For 4K or H.265, plan 4 cores and 8 GB. [Render times](STUDIO.md#what-a-machine-needs).

1. Point a domain at the server. Install Docker and copy the project there.
2. Create `.env`:

   ```
   APP_URL=https://desk.example.com
   ENCRYPTION_KEY=   # openssl rand -base64 32
   SETUP_TOKEN=      # openssl rand -hex 24
   POSTGRES_PASSWORD= # openssl rand -hex 24
   ```

3. Start it. Tables are created or updated first.

   ```bash
   docker compose up -d --build
   ```

4. Put HTTPS in front. The website listens only on the server itself, port 3000. With [Caddy](https://caddyserver.com), the whole configuration is:

   ```
   desk.example.com {
     request_body {
       max_size 2GB
     }
     reverse_proxy 127.0.0.1:3000
   }
   ```

5. Open the site at once, create the owner account with the setup code, and add `https://desk.example.com/api/youtube/callback` to your Google OAuth client.

## Without Docker

Run `npm ci`, `npm run build` and `npm run db:migrate`, then keep `npm run start` and `npm run worker` alive with systemd or a similar service manager. Give the worker two minutes to stop, so it can hand back its jobs.

## Managed hosting

Any host that runs a container continuously works: one service for `npm run start`, one for `npm run worker`, a managed PostgreSQL 16, and S3-compatible storage (`S3_*`), since the two services don't share a disk.

## Watch it

- `/api/health` answers 200 when the website and database work, and says whether the worker is online. Point an uptime monitor at it.
- Both processes log one JSON line for each event. Secrets are removed from logs.
- Failed jobs appear in the app under Automation and as notifications.

## Backups

Three things matter: the database, the media and `ENCRYPTION_KEY`. **The backup leaves out the key on purpose.** Keep it in a password manager. Without it, saved API keys and the YouTube connection have to be entered again. Everything else still works.

Running directly on a machine (needs the PostgreSQL client tools):

```bash
npm run backup
```

It writes `backups/<time>/` and keeps the newest 14. Run it daily with cron and copy the folder to another machine. With S3 storage, turn on versioning in the bucket instead of backing up media here.

With Docker:

```bash
docker compose exec -T db pg_dump -U yta --format=custom youtube_automation > database.dump
```

```bash
docker compose exec -T web tar -czf - -C /data . > media.tar.gz
```

## Restore

Stop the website and worker first. A restore replaces everything in the database it is aimed at, and shows you which one before it asks.

```bash
scripts/restore.sh backups/<time>
```

With Docker:

```bash
docker compose stop web worker
```

```bash
docker compose exec -T db pg_restore -U yta --clean --if-exists --no-owner --single-transaction -d youtube_automation < database.dump
```

```bash
docker compose run --rm -T web tar -xzf - -C /data < media.tar.gz
```

```bash
docker compose up -d
```

Try a restore into an empty database now and then. A backup nobody has restored is only a hope.

## Update

Back up, get the new version, then run `docker compose up -d --build`. Migrations run by themselves. To go back, check out the old version and restore the backup.
