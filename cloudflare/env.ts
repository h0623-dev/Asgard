import type { GameHub } from './game-hub.ts';

/** 게임 Worker(cloudflare/wrangler.jsonc)가 받는 것 */
export interface Env {
  /** 게임 방 하나(Durable Object). 모든 접속이 이 한 곳에 모인다 */
  GAME: DurableObjectNamespace<GameHub>;
  /** 업데이트 묶음 Worker(cloudflare/app.wrangler.jsonc): latest.json, bundles/*.zip */
  APP: Fetcher;
  /** 정적 페이지(deploy/site): 첫 화면, 개인정보처리방침, 계정 삭제 안내 */
  ASSETS: Fetcher;
  /** Google 로그인: 웹 OAuth 클라이언트 ID. `wrangler secret put GOOGLE_WEB_CLIENT_ID` 로 넣는다(docs/04). 없으면 손님 계정만 */
  GOOGLE_WEB_CLIENT_ID?: string;
  /** 이 기간(일) 동안 접속하지 않은 계정을 지운다. 기본 365(개인정보처리방침과 맞춤) */
  INACTIVE_DAYS?: string;
}
