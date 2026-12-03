#!/usr/bin/env sh
set -eu

if [ "$#" -lt 1 ]; then
  echo "Usage: $0 <path-to-backup.sql.gz>"
  exit 1
fi

BACKUP_FILE="$1"
if [ ! -f "$BACKUP_FILE" ]; then
  echo "Backup file not found: $BACKUP_FILE"
  exit 1
fi

echo "Restoring ${BACKUP_FILE} into database ${POSTGRES_DB:-cloudhospital}..."
gunzip -c "$BACKUP_FILE" | psql -h "${POSTGRES_HOST:-postgres}" -U "${POSTGRES_USER:-cloudhospital}" -d "${POSTGRES_DB:-cloudhospital}"
echo "Restore completed successfully."
