# 아스가르드 디펜스 (가제)

NEXON Replay **랩 트랙**으로 만드는 **방치형 디펜스** 모바일 게임입니다. Google Play 출시가 목표입니다.

- 콘텐츠 고유번호: `RL-26G-BH-ZC251-5`
- IP: ⚠️ **결정 필요.** 랩 트랙 가이드상 허용 IP는 **붐힐마을뿐**이고, 아스가르드 등 다른 넥슨 IP와의 콜라보는 금지입니다 → [docs/01](docs/01_랩트랙_자료정리.md)
- 상태: **M0 프로토타입.** 코어 루프, 저장, 방치 보상, UI, 테스트가 동작합니다. 그래픽은 임시 도형입니다.

<img src="docs/screenshots/prototype-v0.1.png" width="300" alt="프로토타입 화면">

## 문서
| 문서 | 내용 |
| --- | --- |
| [01 랩 트랙 자료 정리](docs/01_랩트랙_자료정리.md) | IP 문제, 자료 분류(필수·나중·불필요), 규칙 요약, 필수 표기 |
| [랩 트랙 가이드 원문 사본](docs/reference/LabTrack_참가가이드_원문.md) | 노션 가이드 전체(6단계 + FAQ) |
| [02 게임 기획서](docs/02_게임기획서_GDD.md) | 시스템, 밸런스, 로드맵, 코드 구조 |
| [03 플레이스토어 출시 체크리스트](docs/03_플레이스토어_출시_체크리스트.md) | 계정, 빌드, 정책, 빌드 방법 |

## 개발
Node **24 이상**이 필요합니다(Capacitor 9 요구사항).

```bash
npm install
npm run dev        # 브라우저에서 http://localhost:5173 (개발자도구 모바일 뷰 권장)
npm test           # 단위 테스트 + 밸런스 회귀 테스트
npm run build      # 타입 검사 + 프로덕션 빌드(dist/)
```

### 안드로이드
```bash
npm run android:sync   # 빌드 후 android/ 로 복사
npm run android:open   # Android Studio 열기 → Generate Signed App Bundle
```

## 기술 스택
- **Phaser 4** (TypeScript): 전투 화면 렌더링
- **DOM UI**: HUD, 강화 패널, 모달 (한글 텍스트와 스크롤 목록 처리가 쉬움)
- **Capacitor 9**: 웹 빌드를 안드로이드 앱(AAB)으로 패키징
- **Vite / Vitest**: 빌드, 테스트

게임 규칙(`src/core`)은 렌더링과 분리된 순수 로직이라 테스트와 밸런스 시뮬레이션을 그대로 돌릴 수 있습니다.
IP에 따라 바뀌는 이름과 이미지는 `src/data/theme.ts`와 `assets/ip/`에만 모아 두었습니다.
