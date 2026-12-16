#!/usr/bin/env bash
# 백업에서 되돌리기: deploy/restore.sh ~/balloon-marble-backups/game-20261216-040000.db
# 게임 서버를 잠깐 멈추고 DB 를 바꾼 뒤 다시 켠다. 그 사이 접속한 사람은 다시 연결된다.
set -euo pipefail
[ $# -eq 1 ] && [ -f "$1" ] || { echo "usage: $0 <backup.db>"; exit 2; }
FILE="$(realpath "$1")"
cd "$(dirname "$0")"
docker compose stop game
docker compose run --rm --no-deps -v "$FILE:/restore.db:ro" game \
  sh -c 'cp /restore.db /data/game.db && rm -f /data/game.db-wal /data/game.db-shm'
docker compose start game
echo "restored $FILE"
