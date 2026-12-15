# IP 리소스

> ⚠️ 랩 트랙 리소스는 **승인된 이 콘텐츠에만** 쓸 수 있습니다. 제3자 제공, 공유, 재배포는 중대한 위반입니다.
> 붐힐 원본 저장소 LICENSE도 포크·재배포·AI 학습을 금지합니다. **원본과 가공본 모두 git에 올리지 않습니다.**

| 위치 | 내용 | git |
| --- | --- | --- |
| `assets/ip/raw/boomhill/` | 세계관 문서, 샘플 키트 원본, 형식 문서, LICENSE | 제외 |
| `public/boomhill/` | 게임이 읽는 가공본(캐릭터 시트, 몬스터 아틀라스, 효과, 타일) | 제외 |
| `.cache/boomhill/` | 공식 저장소 sparse clone 캐시 | 제외 |
| `public/bi/` | NEXON REPLAY BI 공식 파일 (https://nexon.link/11z, 직접 받아서 넣기). 변형 없이 사용 | 파일 넣은 뒤 결정 |

모두 `npm run assets`(= `scripts/boomhill/fetch.sh`)로 다시 만들 수 있습니다.

## 그림을 바꾸거나 추가하는 순서

1. 몬스터: `scripts/boomhill/build_assets.py` 의 `MONSTERS` 에 원본 그림 id(`2d/070_monster/…`)를 넣고, `src/data/enemies.ts` 의 `sprite` 키와 맞춥니다.
2. 캐릭터·효과·타일: `KIT_FILES` 에 샘플 키트 이름을 추가합니다.
3. 이름과 설명: `src/data/theme.ts`. 세계관에 없는 이름은 ⚠ 를 붙여 임시 이름임을 표시합니다.
4. `npm run assets` 를 다시 실행합니다.
5. 표기: `src/config.ts`의 `COPYRIGHT_YEAR`, `CREATOR_NAME`, `BI_IMAGE_URL`, `GAME_TITLE`
   - 게임명은 넥슨 공식작이나 후속작으로 오인되지 않게 짓습니다.
