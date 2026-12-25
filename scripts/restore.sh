#!/usr/bin/env bash
# Restores a backup made by backup.sh. Replaces the database contents, so stop the app and worker first.
set -euo pipefail
cd "$(dirname "$0")/.."
src="${1:?Usage: scripts/restore.sh backups/<time>}"
# Values already in the environment win over .env, so a command aimed at one database can't reach another.
for k in DATABASE_URL STORAGE_DIR S3_BUCKET; do export "$k=$(node --env-file-if-exists=.env -p "process.env.$k ?? ''")"; done
[ -n "$DATABASE_URL" ] || { echo "Set DATABASE_URL" >&2; exit 1; }
[ -f "$src/database.dump" ] || { echo "No database.dump in $src" >&2; exit 1; }
if [ "${2:-}" != "--yes" ]; then read -r -p "Replace everything in $(node -p 'const u = new URL(process.env.DATABASE_URL); u.host + u.pathname') with $src? Type yes: " a; [ "$a" = yes ] || exit 1; fi
pg_restore --clean --if-exists --no-owner --single-transaction --dbname="$DATABASE_URL" "$src/database.dump"
if [ -f "$src/media.tar.gz" ]; then mkdir -p "${STORAGE_DIR:-./storage}"; tar -xzf "$src/media.tar.gz" -C "${STORAGE_DIR:-./storage}"; fi
echo "Restored $src"
