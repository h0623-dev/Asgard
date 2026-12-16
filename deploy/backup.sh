#!/usr/bin/env bash
# DB 백업: 서버 안에서 사본을 만들고(최근 14개 유지) 이 컴퓨터의 ~/balloon-marble-backups 로 꺼낸다.
# 매일 새벽 4시에 하려면 crontab -e 에 한 줄 추가(경로는 내 서버에 맞게):
#   0 4 * * * /home/ubuntu/Asgard/deploy/backup.sh >> /home/ubuntu/balloon-marble-backup.log 2>&1
# 서버가 통째로 고장 나도 남도록 ~/balloon-marble-backups 는 가끔 내 컴퓨터로도 내려받아 두세요.
set -euo pipefail
cd "$(dirname "$0")"
OUT="${BACKUP_OUT:-$HOME/balloon-marble-backups}"
mkdir -p "$OUT"
docker compose exec -T game node server/backup.ts
docker compose cp game:/data/backups/. "$OUT/"
find "$OUT" -name 'game-*.db' -mtime +30 -delete   # 꺼낸 사본은 30일까지
echo "$(date -u +%FT%TZ) ok -> $OUT"
