#!/usr/bin/env bash
set -euo pipefail

CONTAINER="${CONTAINER:-stitchgrid}"
DB_PATH="${STITCHGRID_DB:-/app/data/stitchgrid.sqlite}"
BACKUP_DIR="${BACKUP_DIR:-/root/backups/stitchgrid}"
KEEP_DAYS="${KEEP_DAYS:-14}"
TIMESTAMP="$(date +%F-%H%M)"
TMP_IN_CONTAINER="/app/data/.backup-${TIMESTAMP}.sqlite"
OUT_FILE="${BACKUP_DIR}/stitchgrid-${TIMESTAMP}.sqlite"

mkdir -p "$BACKUP_DIR"

# Safe online snapshot that includes committed WAL frames without stopping the container.
docker exec "$CONTAINER" bun -e "
  import { Database } from 'bun:sqlite';
  const db = new Database(process.argv[1]);
  db.exec(\"VACUUM INTO '\" + process.argv[2].replace(/'/g, \"''\") + \"'\");
  db.close();
" "$DB_PATH" "$TMP_IN_CONTAINER"

docker cp "${CONTAINER}:${TMP_IN_CONTAINER}" "$OUT_FILE"
docker exec "$CONTAINER" rm -f "$TMP_IN_CONTAINER"

chmod 600 "$OUT_FILE"

# Optional off-site upload via rclone (e.g., RCLONE_REMOTE=r2:stitchgrid-backups)
if [ -n "${RCLONE_REMOTE:-}" ]; then
  rclone copy "$OUT_FILE" "$RCLONE_REMOTE"
fi

# Retain local backups for KEEP_DAYS days.
find "$BACKUP_DIR" -name 'stitchgrid-*.sqlite' -mtime "+${KEEP_DAYS}" -delete

echo "Backup saved: $OUT_FILE"
