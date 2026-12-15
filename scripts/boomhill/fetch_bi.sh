#!/usr/bin/env bash
# NEXON REPLAY BI 공식 파일을 받는다.
#   https://nexon.link/11z → 노션 'NEXON REPLAY BI 표기 가이드' 페이지의 첨부파일
#   "[NEXON REPLAY] Brand Guidelines.zip" (가이드 PDF, 로고 PNG 4종, BI 영상)
#
# 만드는 것 (둘 다 .gitignore 대상, 저장소에 올리지 않는다):
#   assets/ip/raw/bi/   zip 원본을 푼 것(PDF, 로고, 영상)
#   public/bi/          게임 시작 화면용 가로형 흰색 로고 (원본을 비율 그대로 1/5 축소만, 다른 변형 없음)
#
# 자동으로 못 받으면: 브라우저로 https://nexon.link/11z 를 열어 zip을 받고
#   .cache/boomhill/replay_bi.zip 으로 저장한 뒤 이 스크립트를 다시 실행한다.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
CACHE="${BOOMHILL_CACHE:-$ROOT/.cache/boomhill}"
ZIP="$CACHE/replay_bi.zip"
mkdir -p "$CACHE"

# 노션 페이지의 첨부파일 블록 (2026-12 확인)
SITE="https://nexoncompany.notion.site"
BLOCK="429dadb5-6b2f-8063-ba71-f03e284d93d6"
SPACE="1a291f48-3828-4423-85ef-2bfe48757949"
FILE="attachment:b8b2e702-ee8f-49db-89af-fc2b0df2c5d0:NEXON_REPLAY_Brand_Guidelines.zip"

manual() {
  echo "⚠️  BI 파일을 자동으로 받지 못했습니다."
  echo "   브라우저로 https://nexon.link/11z 를 열고 '[NEXON REPLAY] Brand Guidelines.zip' 을 받아"
  echo "   $ZIP 로 저장한 뒤 다시 실행하세요: bash scripts/boomhill/fetch_bi.sh"
  exit 1
}

if [ -s "$ZIP" ]; then
  echo "· BI: 캐시 사용 ($ZIP)"
else
  echo "· BI: 받는 중..."
  body="{\"urls\":[{\"url\":\"$FILE\",\"permissionRecord\":{\"table\":\"block\",\"id\":\"$BLOCK\",\"spaceId\":\"$SPACE\"}}]}"
  url="$(curl -fsS -m 30 -X POST "$SITE/api/v3/getSignedFileUrls" -H 'content-type: application/json' --data "$body" \
    | python3 -I -c 'import sys, json; print(json.load(sys.stdin)["signedUrls"][0])' 2>/dev/null)" || manual
  [ -n "$url" ] || manual
  curl -fsSL -m 300 -o "$ZIP.part" "$url" || { rm -f "$ZIP.part"; manual; }
  mv "$ZIP.part" "$ZIP"
fi

python3 -I - "$ZIP" "$ROOT/assets/ip/raw/bi" "$ROOT/public/bi" <<'PY'
import io, shutil, sys, zipfile
from pathlib import Path
from PIL import Image

zip_path, raw, pub = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
for d in (raw, pub):
    shutil.rmtree(d, ignore_errors=True)
    d.mkdir(parents=True)

def safe_extract(zf, dest):
    for info in zf.infolist():
        target = (dest / info.filename).resolve()
        if dest.resolve() not in target.parents and target != dest.resolve():
            raise SystemExit(f'zip 안의 경로가 이상합니다: {info.filename}')
    zf.extractall(dest)

with zipfile.ZipFile(zip_path) as zf:
    safe_extract(zf, raw)
with zipfile.ZipFile(raw / 'REPLAY_BI_IMG.zip') as zf:
    safe_extract(zf, raw / 'img')

# 가이드: 게임 시작 화면에는 '가로형 로고' 또는 'BI 영상'. 검은 배경에는 흰색 로고.
# 원본은 8000x4500(투명 여백 포함)이라 모바일 메모리에 무겁다 → 비율 그대로 1/5만 축소.
src = raw / 'img' / 'REPLAY_logo_Horizontal Logo_White.png'
im = Image.open(src).convert('RGBA')
w, h = im.size
scale = 5
im.resize((round(w / scale), round(h / scale)), Image.LANCZOS).save(pub / 'replay_bi_horizontal_white.png', optimize=True)
print(f'완료: assets/ip/raw/bi/ (원본), public/bi/replay_bi_horizontal_white.png ({w}x{h} → 1/{scale})')
PY
