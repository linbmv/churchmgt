#!/bin/sh
# Daily encrypted pg_dump with retention: 30 daily + 12 monthly copies.
# Runs as the backup service's entrypoint; loops forever.
set -eu

DAILY_DIR=/backups/daily
MONTHLY_DIR=/backups/monthly
INTERVAL="${BACKUP_INTERVAL_SECONDS:-86400}"
mkdir -p "$DAILY_DIR" "$MONTHLY_DIR"

# postgres:16-alpine does not ship openssl
command -v openssl >/dev/null 2>&1 || apk add --no-cache openssl

while true; do
  STAMP="$(date +%Y%m%d-%H%M%S)"
  MONTH="$(date +%Y%m)"
  FILE="$DAILY_DIR/pacams-$STAMP.sql.gz.enc"

  echo "[backup] $STAMP dumping $PGDATABASE ..."
  if pg_dump --no-owner --format=plain "$PGDATABASE" \
    | gzip \
    | openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_PASSPHRASE -out "$FILE"; then
    echo "[backup] wrote $FILE ($(du -h "$FILE" | cut -f1))"

    # First successful dump of each month becomes the monthly copy
    MONTHLY_FILE="$MONTHLY_DIR/pacams-$MONTH.sql.gz.enc"
    if [ ! -f "$MONTHLY_FILE" ]; then
      cp "$FILE" "$MONTHLY_FILE"
      echo "[backup] monthly copy $MONTHLY_FILE"
    fi

    # Retention: keep 30 daily, 12 monthly (oldest removed first)
    ls -1t "$DAILY_DIR"/*.enc 2>/dev/null | tail -n +31 | xargs -r rm -f
    ls -1t "$MONTHLY_DIR"/*.enc 2>/dev/null | tail -n +13 | xargs -r rm -f
  else
    echo "[backup] ERROR: pg_dump failed; will retry next cycle" >&2
    rm -f "$FILE"
  fi

  sleep "$INTERVAL"
done
