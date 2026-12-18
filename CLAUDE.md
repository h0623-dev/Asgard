# 풍선마블 — 작업 규칙

붐힐마을 IP(NEXON REPLAY 랩 트랙)로 만드는 온라인 턴제 주사위 보드게임. 안드로이드 앱(Capacitor) + 게임 서버(`server/`).

## 절대 규칙 (개발이 끝나고 운영할 때도 유지)
사용자가 2026-12-16 에 정한 규칙입니다. 어떤 작업도 이를 깨지 않습니다. 바꿔야 할 것 같으면 먼저 사용자에게 묻습니다.

1. **그림은 붐힐마을 에셋만 쓴다.** 다른 게임·스톡·생성 이미지를 넣지 않는다. 새 그림이 필요하면 붐힐 에셋(`scripts/boomhill/build_assets.py`)에서 찾고, 없으면 사용자에게 묻는다.
   - 유일한 예외(사용자 2026-12-16): **Google 로그인 마크**. 로그인 버튼에 Google 이 브랜드 가이드로 정한 공식 마크를 가이드대로만 쓴다. 다른 곳·다른 그림으로 넓히지 않는다.
2. **자동 업데이트 기능을 유지한다.** 새 버전을 올리면 실행 중인 앱에는 "업데이트가 필요합니다" 팝업이 뜨고 게임이 종료되며, 다음 실행 때 자동으로 업데이트된다. 이 흐름을 끄거나 우회하는 변경을 하지 않는다. 구조와 올리는 법: `docs/04_서버_배포.md` 의 'A-3'·'업데이트 올리기', 코드: `src/platform/updater.ts`, `cloudflare/game-hub.ts`(서버는 Cloudflare), `server/release.ts`(Node 서버).
3. **안드로이드 앱으로 출시한다(웹앱이 아님).** Google Play 에 Capacitor 네이티브 앱으로 올린다.
4. **대화·설명·결과는 무조건 한국어로 한다**(사용자 2026-12-16, 같은 날 다시 강조). 답변, 설명, 진행 상황 알림, 질문, 할 일 안내, 작업이 끝난 뒤의 결과 보고와 요약까지 모두 한국어로 쓴다. 결과 보고를 영어로 쓰면 규칙 위반이다. 화면 메뉴 이름이 영어로만 나오면 한글 설명 뒤에 영어 이름을 그대로 적는다.

## 늘 지킬 것
- **지금은 개발 단계입니다**(사용자 2026-12-16). 출시 준비를 먼저 꺼내지 않고, 참고작에 견주어 없는 기능(온라인 기능 포함)을 만드는 데 집중합니다. 할 일 목록은 `docs/02` 의 '10. 앞으로'.
- 저장소가 공개입니다. 붐힐 에셋, NEXON REPLAY BI, 그것으로 만든 파일(앱 아이콘·스플래시, 스토어 그림, APK, 업데이트 묶음 `release/`)은 git 에 올리지 않습니다(`.gitignore`).
- 랩 트랙: 대한민국만 판매, 인게임 광고 없음, 결제는 Google Play 결제만, 시작할 때 BI 2초 이상, 콘텐츠 고유번호·출처 문구 표기(`docs/01`, `docs/03`).
- 이름: '부루마불', '크레이지아케이드', 다른 게임 이름, 넥슨 CI·공식 BnB 로고를 게임·스토어 글에 쓰지 않습니다(`docs/01`).
- 업데이트 묶음(웹 코드와 그림)으로 바꿀 수 없는 것 — 안드로이드 코드, Capacitor 플러그인 추가·변경 — 을 바꾸면 `android/app/build.gradle` 의 `versionCode` 를 올리고 `npm run release:web -- --min-native <versionCode>` 로 스토어 업데이트를 요구합니다.
- 개인정보처리방침(`deploy/site/privacy.html`)과 실제로 저장하는 정보가 늘 맞아야 합니다.

## 명령
```
npm test                 # 규칙·서버 테스트
npm run build            # 타입 검사 + 웹 빌드
npm run balance          # 봇끼리 수만 판으로 밸런스 재기(docs/02 6장)
npm run assets           # 붐힐 에셋 받기(+ 앱 아이콘·스플래시)
npm run assets:all       # 붐힐 공식 저장소 6개 전부와 3D 원본 zip 받기(.cache/boomhill/all, git 에 안 올림)
npm run release:web      # 업데이트 묶음 만들기(release/app/). -- --cloudflare 로 올림 — docs/04 A-3
npm run cf:dev           # 게임 서버를 Cloudflare 런타임으로 로컬 실행(cloudflare/)
npm run cf:deploy        # 게임 서버를 Cloudflare 에 올리기(진행 중인 판이 끝남) — docs/04 A
npm run android:sync     # 웹 빌드를 android/ 로 복사(Capacitor CLI 는 Node 24 이상)
npm run play:upload      # AAB 를 Play Console 내부 테스트에 올리기(서비스 계정 키 필요) — docs/03 '명령으로 올리기'
```
