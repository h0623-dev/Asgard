#!/usr/bin/env bash
# 붐힐마을 공식 에셋 저장소 6개(허브 + 게임 5개)를 통째로 받아 .cache/boomhill/all/ 에 둔다.
#  - 게임이 쓰는 것만 골라 받는 `npm run assets`(fetch.sh)와 달리, 그림·모델·문서 전부를 받는다.
#  - 이미 받았으면 최신으로 맞춘다. .cache/ 는 .gitignore 대상이라 git 에 올라가지 않는다.
#  - 다른 곳에 두려면: BOOMHILL_ALL=/경로 npm run assets:all
#
# ⚠️ NEXON REPLAY Lab Track 참가 승인을 받은 창작자만 이용할 수 있다. 재배포 금지(LICENSE).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DEST="${BOOMHILL_ALL:-$ROOT/.cache/boomhill/all}"
mkdir -p "$DEST"

REPOS=(Boomhill Boomhill-BnB Boomhill-BnBM Boomhill-BubbleFighter Boomhill-BubbleFighterAdventure Boomhill-AirRider)
for r in "${REPOS[@]}"; do
  d="$DEST/$r"
  if [ -d "$d/.git" ]; then
    echo "· $r: 최신으로 맞추는 중..."
    git -C "$d" fetch -q --depth 1 origin
    git -C "$d" reset -q --hard FETCH_HEAD
  else
    echo "· $r: 받는 중..."
    git clone -q --depth 1 "https://github.com/NEXON-REPLAY/$r.git" "$d"
  fi
done

# 3D 게임의 원본 zip(압축하지 않은 GLB·원래 해상도 텍스처·전체 동작). 저장소가 아니라 Releases 에 있어
# 각 저장소 README 의 '3D 원본 zip' 표에 적힌 주소에서 받는다. 이미 받은 파일은 건너뛴다.
ORIG="$DEST/_originals"
for r in "${REPOS[@]}"; do
  { grep -oE "https://github.com/NEXON-REPLAY/$r/releases/download/[^)]+\.zip" "$DEST/$r/README.md" 2>/dev/null || true; } | sort -u | while read -r url; do
    out="$ORIG/$r/$(basename "$url")"
    [ -s "$out" ] && continue
    mkdir -p "$ORIG/$r"
    echo "· $r: $(basename "$url") 받는 중..."
    curl -fsSL --retry 3 -o "$out.part" "$url" && mv "$out.part" "$out"
  done
done

echo
echo "받은 곳: $DEST"
for r in "${REPOS[@]}"; do
  printf '  %-34s %6s  파일 %s개\n' "$r" "$(du -sh --exclude=.git "$DEST/$r" | cut -f1)" "$(git -C "$DEST/$r" ls-files | wc -l)"
done
[ -d "$ORIG" ] && printf '  %-34s %6s  zip %s개\n' "_originals(3D 원본 zip)" "$(du -sh "$ORIG" | cut -f1)" "$(find "$ORIG" -name '*.zip' | wc -l)"
