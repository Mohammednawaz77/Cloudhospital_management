#!/usr/bin/env sh
set -eu

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_DIR="${BACKUP_DIR:-/backups}"
FILENAME="cloudhospital_${TIMESTAMP}.sql.gz"

mkdir -p "$BACKUP_DIR"

pg_dump -h "${POSTGRES_HOST:-postgres}" -U "${POSTGRES_USER:-cloudhospital}" "${POSTGRES_DB:-cloudhospital}" \
  | gzip > "${BACKUP_DIR}/${FILENAME}"

echo "Backup written to ${BACKUP_DIR}/${FILENAME}"
