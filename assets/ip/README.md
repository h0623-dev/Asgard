# IP 리소스

> ⚠️ 랩 트랙 리소스는 **승인된 이 콘텐츠에만** 쓸 수 있습니다. 제3자 제공, 공유, 재배포는 중대한 위반입니다.
> 붐힐 원본 저장소 LICENSE도 포크·재배포·AI 학습을 금지합니다. **원본과 가공본 모두 git에 올리지 않습니다.**

| 위치 | 내용 | git |
| --- | --- | --- |
| `assets/ip/raw/boomhill/` | 세계관 문서, 샘플 키트 원본, 형식 문서, LICENSE | 제외 |
| `public/boomhill/` | 게임이 읽는 가공본(캐릭터 시트 10명, 초상화, 아이콘, 몬스터 아틀라스, 효과, 타일) | 제외 |
| `.cache/boomhill/` | 공식 저장소 sparse clone 캐시 | 제외 |
| `assets/ip/raw/bi/` | NEXON REPLAY BI zip 원본(가이드 PDF, 로고 4종, BI 영상) | 제외 |
| `public/bi/` | 시작 화면용 가로형 흰색 로고(비율 그대로 1/5 축소만) | 제외 |

모두 `npm run assets`(= `scripts/boomhill/fetch.sh`, BI는 그 안의 `fetch_bi.sh`)로 다시 만들 수 있습니다.
BI를 자동으로 못 받으면 https://nexon.link/11z 에서 zip을 받아 `.cache/boomhill/replay_bi.zip` 으로 저장하고 `bash scripts/boomhill/fetch_bi.sh` 를 실행합니다.

## 그림을 바꾸거나 추가하는 순서

1. 몬스터: `scripts/boomhill/build_assets.py` 의 `MONSTERS` 에 원본 그림 id(`2d/070_monster/…`)를 넣고, `src/shared/data.ts` `MONSTERS` 의 `sprite` 키와 맞춥니다.
2. 캐릭터·효과·타일: `KIT_FILES` 에 샘플 키트 이름을 추가합니다.
   샘플 키트에 없는 캐릭터는 `BOMBERS` 에 `게임 id: 원본 코드(C00~)` 를 넣으면 `2d/020_bomber` 의 부위 레이어(A→B→C, 부위마다 Static→Adjust)를 키트와 같은 형식으로 합성합니다. id 는 `src/shared/data.ts` 의 `CHAR_IDS` 와 같아야 합니다.
3. 아이콘(아이템 카드, 코인, 장식, 이모트): `ICONS` 에 원본 그림 경로를 넣습니다(첫 프레임만 씀).
4. 이름과 설명: `src/shared/data.ts`. 세계관에 없는 이름은 설명형 임시 이름(예: 숲 몬스터)으로 씁니다.
5. `npm run assets` 를 다시 실행합니다.
6. 표기: `src/config.ts`의 `COPYRIGHT_YEAR`, `CREATOR_NAME`, `BI_IMAGE_URL`, `GAME_TITLE`
   - 게임명은 넥슨 공식작이나 후속작으로 오인되지 않게 짓습니다.
