#!/usr/bin/env bash
# Nightly database backup. Add to the host's crontab, e.g.:
#   15 3 * * * /opt/infraops/deploy/backup.sh >> /var/log/infraops-backup.log 2>&1
# Copy the dumps off the server (object storage or another machine); keep secrets/kek backed up separately.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p backups
stamp=$(date -u +%Y%m%dT%H%M%SZ)
docker compose -f docker-compose.prod.yml exec -T postgres pg_dump -U infraops -d infraops -Fc > "backups/infraops-$stamp.dump"
find backups -name 'infraops-*.dump' -mtime +14 -delete
echo "backup ok: backups/infraops-$stamp.dump"
