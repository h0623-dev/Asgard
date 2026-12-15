# IP 리소스

- `raw/`: 넥슨 리플레이에서 받은 원본 자료. **git에 올리지 않습니다** (`.gitignore`). 재배포 범위를 확인하기 전까지 로컬에만 둡니다.
- 이 폴더 바로 아래: 게임에 실제로 쓰는 가공본(스프라이트 시트, 아이콘 등)만 둡니다.

## 임시 그래픽을 IP 리소스로 바꾸는 순서

1. 이름과 설명은 `src/data/theme.ts`에서 공식 직업명, 몬스터명, 지명으로 교체합니다.
2. 이미지는 `src/game/BattleScene.ts`의 `drawHero`, `drawEnemy`, `drawBackground`(지금은 도형)를 스프라이트로 교체합니다. Phaser `this.load.spritesheet()`로 `preload()`에서 불러옵니다.
3. 수치(`src/data/*.ts`)는 IP와 상관없으니 그대로 둡니다.
4. 표기는 `src/config.ts`의 `IP_CREDIT_TEXT`를 가이드의 공식 문구로 바꿉니다.
