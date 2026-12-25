#!/usr/bin/env bash
# Backs up the database and local media into backups/<time>/. Keeps the newest KEEP (default 14).
# The encryption key is NOT included: store ENCRYPTION_KEY somewhere safe, or saved API keys can't be read again.
set -euo pipefail
cd "$(dirname "$0")/.."
# Values already in the environment win over .env, so a command aimed at one database can't reach another.
for k in DATABASE_URL STORAGE_DIR S3_BUCKET; do export "$k=$(node --env-file-if-exists=.env -p "process.env.$k ?? ''")"; done
[ -n "$DATABASE_URL" ] || { echo "Set DATABASE_URL" >&2; exit 1; }
out="backups/$(date -u +%Y%m%dT%H%M%SZ)"; mkdir -p "$out"; chmod 700 backups "$out"
pg_dump --format=custom --no-owner --file="$out/database.dump" "$DATABASE_URL"
if [ -z "${S3_BUCKET:-}" ] && [ -d "${STORAGE_DIR:-./storage}" ]; then tar -czf "$out/media.tar.gz" -C "${STORAGE_DIR:-./storage}" .; fi
pg_restore --list "$out/database.dump" > /dev/null
find backups -mindepth 1 -maxdepth 1 -type d -name '20*Z' | sort -r | tail -n "+$(( ${KEEP:-14} + 1 ))" | xargs -r rm -rf --
echo "Backup written to $out"
