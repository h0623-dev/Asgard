# IP 리소스

> ⚠️ 랩 트랙 리소스는 **승인된 이 콘텐츠에만** 쓸 수 있습니다. 제3자 제공, 공유, 재배포는 중대한 위반입니다.
> 이 저장소가 공개 저장소라면 원본 에셋을 절대 커밋하지 마세요.

- `raw/`: 넥슨 리플레이에서 받은 원본 자료. **git에 올리지 않습니다** (`.gitignore`).
- `public/bi/`(프로젝트 루트): NEXON REPLAY BI 공식 파일 (https://nexon.link/11z). 변형 없이 사용합니다.

## 임시 그래픽을 IP 리소스로 바꾸는 순서

1. 이름과 설명: `src/data/theme.ts`에서 공식 세계관 문서의 캐릭터명과 지명으로 교체합니다.
2. 이미지: `src/game/BattleScene.ts`의 `drawHero`, `drawEnemy`, `drawBackground`(지금은 도형)를 스프라이트로 교체합니다. Phaser `preload()`에서 `this.load.spritesheet()`로 불러옵니다.
3. 수치(`src/data/*.ts`)는 IP와 상관없으니 그대로 둡니다.
4. 표기: `src/config.ts`의 `COPYRIGHT_YEAR`, `CREATOR_NAME`, `BI_IMAGE_URL`, `GAME_TITLE`
   - 게임명은 넥슨 공식작이나 후속작으로 오인되지 않게 짓습니다.
