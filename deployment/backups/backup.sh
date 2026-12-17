#!/bin/sh
# Nightly encrypted backup (Phase 1): pg_dump | gzip | AES-256-CBC (pbkdf2),
# 30-day retention (BACKUP_RETENTION_DAYS). Requires: DATABASE_URL,
# BACKUP_PASSPHRASE. Runs in the `backup` compose service or manually.
# The Node alternative (backend/scripts/backup.ts, AES-256-GCM + BackupLog)
# is the mechanism proven in the Phase 1 restore drill; either is valid —
# pick ONE per environment and document it in docs/RUNBOOK.md.
set -eu

: "${DATABASE_URL:?DATABASE_URL is required}"
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE is required}"

BACKUP_DIR="${BACKUP_DIR:-/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
mkdir -p "$BACKUP_DIR"

STAMP="$(date +%Y%m%d_%H%M%S)"
OUT="$BACKUP_DIR/cloudhospital_$STAMP.sql.gz.enc"

pg_dump "$DATABASE_URL" | gzip | openssl enc -aes-256-cbc -salt -pbkdf2 \
  -pass env:BACKUP_PASSPHRASE -out "$OUT"

# Retention: delete encrypted dumps older than the retention window.
find "$BACKUP_DIR" -name 'cloudhospital_*.sql.gz.enc' -type f -mtime "+$RETENTION_DAYS" -delete

echo "backup written: $OUT ($(stat -c %s "$OUT" 2>/dev/null || stat -f %z "$OUT"))"
