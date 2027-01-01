#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/smart_attendance}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
DATABASE_URL="${DATABASE_URL:-postgresql://postgres:postgres@localhost:5432/smart_attendance}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
FILE_PATH="${BACKUP_DIR}/smart_attendance_${TIMESTAMP}.sql.gz"

mkdir -p "$BACKUP_DIR"
pg_dump "$DATABASE_URL" | gzip > "$FILE_PATH"
find "$BACKUP_DIR" -type f -name "*.sql.gz" -mtime +"$RETENTION_DAYS" -delete
echo "Backup created: $FILE_PATH"
