#!/usr/bin/env bash
# 붐힐마을 공식 에셋 저장소(github.com/NEXON-REPLAY)에서 필요한 파일만 받아
#  - public/boomhill/      게임이 읽는 에셋(캐릭터, 아이콘, 효과, 타일)
#  - assets/ip/raw/        참고 자료(세계관 문서, 라이선스, 샘플 키트 원본)
#  - public/bi/            NEXON REPLAY BI 로고(fetch_bi.sh)
# 을 만든다. 둘 다 .gitignore 대상이다.
#
# ⚠️ NEXON REPLAY Lab Track 참가 승인을 받은 창작자만 이용할 수 있다. 재배포 금지.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
CACHE="${BOOMHILL_CACHE:-$ROOT/.cache/boomhill}"
mkdir -p "$CACHE"

clone() { # <url> <dir>
  if [ -d "$CACHE/$2/.git" ]; then
    echo "· $2: 캐시 사용 ($CACHE/$2)"
  else
    echo "· $2: 받는 중..."
    GIT_LFS_SKIP_SMUDGE=1 git clone -q --depth 1 --filter=blob:none --sparse "$1" "$CACHE/$2"
  fi
}

clone https://github.com/NEXON-REPLAY/Boomhill.git hub
git -C "$CACHE/hub" sparse-checkout set --no-cone /sample-kit/ /lore/ /docs/ /LICENSE /NOTICE /README.md

clone https://github.com/NEXON-REPLAY/Boomhill-BnB.git bnb
python3 -I "$ROOT/scripts/boomhill/build_assets.py" list-paths > "$CACHE/bnb-paths.txt"
git -C "$CACHE/bnb" sparse-checkout set --no-cone --stdin < "$CACHE/bnb-paths.txt"

python3 -I "$ROOT/scripts/boomhill/build_assets.py" build "$CACHE/hub" "$CACHE/bnb" "$ROOT/public/boomhill"
# 앱 아이콘·스플래시(android/app/src/art/res)와 Play 스토어 아이콘(assets/store)
python3 -I "$ROOT/scripts/boomhill/build_assets.py" app-art "$ROOT/public/boomhill" "$ROOT/android/app/src/art/res" "$ROOT/assets/store"

RAW="$ROOT/assets/ip/raw/boomhill"
rm -rf "$RAW" && mkdir -p "$RAW"
cp -R "$CACHE/hub/lore/md" "$RAW/lore"
cp -R "$CACHE/hub/sample-kit" "$RAW/sample-kit"
cp -R "$CACHE/hub/docs" "$RAW/docs"
cp "$CACHE/hub/LICENSE" "$CACHE/hub/NOTICE" "$CACHE/hub/README.md" "$RAW/"
echo "완료: public/boomhill/, assets/ip/raw/boomhill/, android/app/src/art/res/, assets/store/"

# NEXON REPLAY BI(게임 시작 화면 필수 표기). 실패해도 나머지 에셋은 그대로 쓴다.
bash "$ROOT/scripts/boomhill/fetch_bi.sh" || true
