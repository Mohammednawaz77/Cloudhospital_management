#!/bin/sh
# Restore (Phase 1): decrypt + gunzip + psql --single-transaction.
# SAFETY GATES:
#   - CONFIRM_RESTORE=YES must be set explicitly.
#   - RESTORE_DATABASE_URL must be set (never defaults to DATABASE_URL).
#   - A pre-restore dump of the target is taken first.
# Usage: CONFIRM_RESTORE=YES RESTORE_DATABASE_URL=postgresql://... \
#          BACKUP_PASSPHRASE=... ./restore.sh <backup.sql.gz.enc>
set -eu

FILE="${1:-}"
[ -n "$FILE" ] || { echo "usage: restore.sh <backup.sql.gz.enc>" >&2; exit 1; }
[ "${CONFIRM_RESTORE:-}" = "YES" ] || { echo "refusing: set CONFIRM_RESTORE=YES to restore" >&2; exit 1; }
: "${RESTORE_DATABASE_URL:?RESTORE_DATABASE_URL is required}"
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE is required}"
[ -f "$FILE" ] || { echo "backup file not found: $FILE" >&2; exit 1; }

BACKUP_DIR="${BACKUP_DIR:-/backups}"
PRE="$(date +%Y%m%d_%H%M%S)"
echo "taking pre-restore safety dump of target..."
pg_dump "$RESTORE_DATABASE_URL" | gzip > "$BACKUP_DIR/pre_restore_$PRE.sql.gz"

echo "restoring $FILE into target (single transaction)..."
openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE -in "$FILE" \
  | gunzip \
  | psql "$RESTORE_DATABASE_URL" --single-transaction -v ON_ERROR_STOP=1

echo "restore complete. Pre-restore dump: $BACKUP_DIR/pre_restore_$PRE.sql.gz"
