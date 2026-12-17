import type { GameHub } from './game-hub.ts';

/** 게임 Worker(cloudflare/wrangler.jsonc)가 받는 것 */
export interface Env {
  /** 게임 방 하나(Durable Object). 모든 접속이 이 한 곳에 모인다 */
  GAME: DurableObjectNamespace<GameHub>;
  /** 자동 업데이트 묶음(KV): latest.json, bundles/<빌드 번호>.zip, manifests/<빌드 번호>.json — scripts/release-web.ts --cloudflare */
  RELEASES: KVNamespace;
  /** Google 로그인: 웹 OAuth 클라이언트 ID. `wrangler secret put GOOGLE_WEB_CLIENT_ID` 로 넣는다(docs/04). 없으면 손님 계정만 */
  GOOGLE_WEB_CLIENT_ID?: string;
  /** 다이아 충전: Play Console 의 앱 공개 라이선스 키(Base64 한 줄, server/play-billing.ts). 대시보드의 변수 및 비밀(Variables and Secrets)에서 넣는다(docs/04). 없으면 충전을 받지 않는다 */
  PLAY_LICENSE_KEY?: string;
  /** 이 기간(일) 동안 접속하지 않은 계정을 지운다. 기본 365(개인정보처리방침과 맞춤) */
  INACTIVE_DAYS?: string;
  /** 운영자 화면(신고 /admin/reports, 선물 코드 /admin/gifts — server/admin.ts)의 비밀 값(16자 이상). 대시보드의 변수 및 비밀(Variables and Secrets)에서 넣는다(docs/04). 없으면 그 화면이 없다 */
  ADMIN_TOKEN?: string;
}
