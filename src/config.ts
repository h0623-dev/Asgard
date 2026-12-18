/**
 * 프로젝트 전역 설정.
 * 랩 트랙 관련 표기(콘텐츠 고유번호, IP 표기 문구)는 반드시 이 파일 한 곳에서만 관리한다.
 */
/**
 * 게임명(2026-12-16 '풍선마블'로 바꿈). 앱 이름(capacitor.config.ts, android strings.xml),
 * index.html, deploy/site 페이지, 스토어 글(docs/05)도 같이 바꾼다.
 * 넥슨 공식작·후속작으로 오인될 이름(예: '크레이지아케이드 ○○')과 다른 회사 게임의 이름은 쓰지 않는다.
 */
export const GAME_TITLE = '풍선마블';
/** 사람이 읽는 버전(package.json 의 version) */
export const GAME_VERSION = __APP_VERSION__;
/**
 * 빌드 번호(버전 + 내용 해시, vite.config.ts). 자동 업데이트와 서버가 "최신 앱인지"를 이 값으로 본다.
 * 업데이트 묶음의 latest.json 의 version 과 같으면 최신이다
 */
export const BUILD_ID = __BUILD_ID__;

// ── NEXON Replay 랩 트랙 필수 표기 (docs/reference/LabTrack_참가가이드_원문.md STEP 3) ──

/** 발급받은 콘텐츠 고유번호. 하이픈까지 그대로 한 줄로 표기해야 하며 줄이거나 바꿀 수 없다. */
export const CONTENT_ID = 'RL-26G-BH-HQHJT-Q';
/**
 * 화면 표기용. 가이드의 형식 예시("REPLAY No. RL-26G-BH-1A1AA-0")를 따른다.
 * TODO: '콘텐츠 고유번호 표기 가이드'(replay.nexon.com) 원문으로 최종 확인.
 */
export const CONTENT_ID_LABEL = `REPLAY No. ${CONTENT_ID}`;

/** 출처 표기(국문/영문) — 가이드 문구 그대로. 게임 시작 화면 + 스토어 설명란 필수 */
export const SOURCE_NOTICE_KO =
  '본 게임은 ㈜넥슨코리아의 IP를 활용하여 제작된 2차 창작물이며, ㈜넥슨코리아의 공식적인 입장을 대변하지 않습니다.';
export const SOURCE_NOTICE_EN =
  "This game is a derivative work based on NEXON Korea Corporation's IP and does not represent the official position of NEXON Korea Corporation.";

/**
 * 저작권 표기 — 인게임 설정/정보 화면 + 스토어 설명란 필수.
 * TODO: 발행연도(정식 공개 연도)와 창작자명(신청 명의)을 입력할 것.
 */
export const COPYRIGHT_YEAR = '[발행연도]';
export const CREATOR_NAME = '[창작자명 또는 법인명]';
export const COPYRIGHT_TEXT = `© ${COPYRIGHT_YEAR} NEXON Korea Corporation & ${CREATOR_NAME} All Rights Reserved.`;

/**
 * NEXON REPLAY BI 이미지 경로(public/ 기준). `npm run assets`(scripts/boomhill/fetch_bi.sh)가
 * 공식 zip(https://nexon.link/11z)의 가로형 흰색 로고를 비율 그대로 축소해 넣는다. 다른 변형 금지.
 * 파일이 없으면 자리표시 박스를 그린다.
 * 가이드: 게임 시작 화면에 2초 이상, 로고 너비 32px 이상(웹 최소 크기). 검은 배경에는 흰색 로고.
 */
export const BI_IMAGE_URL: string | null = 'bi/replay_bi_horizontal_white.png';
/** 로고가 화면에 뜬 뒤부터 센다(로딩 시간 제외). */
export const BI_MIN_DISPLAY_MS = 2500;

/** 붐힐마을 에셋 폴더(public/ 기준, `npm run assets`가 만든다. git에는 올리지 않는다) */
export const ART_BASE = 'boomhill/';

/** 기기에 남기는 값(localStorage) */
export const STORAGE_KEYS = {
  /** 손님 계정 토큰(서버가 발급). 지우면 새 계정이 된다 */
  token: 'boomhill-dice/token',
  /** 마지막으로 받은 프로필(오프라인 연습용) */
  profile: 'boomhill-dice/profile',
  /** 자동 업데이트: 바꾸려던 묶음의 빌드 번호(다음에 켜졌을 때 성공했는지 본다) */
  updatePending: 'boomhill-dice/update-pending',
  /** 자동 업데이트: 적용하지 못한 묶음의 빌드 번호 */
  updateFailed: 'boomhill-dice/update-failed',
  /** 대전 탭에서 마지막으로 고른 판 방식·판 */
  playPrefs: 'boomhill-dice/play-prefs',
  /** 채팅에서 차단한 사람(공개 번호와 그때의 이름). 이 기기에만 저장 */
  blocked: 'boomhill-dice/blocked',
  /** 튜토리얼을 서버 없이 끝냈다: 다음에 접속하면 보상을 받으러 알린다 */
  tutorialPending: 'boomhill-dice/tutorial-pending',
  /** 처음 접속한 이용자에게 튜토리얼을 권했다(한 번만) */
  tutorialAsked: 'boomhill-dice/tutorial-asked',
} as const;

/**
 * 게임 서버 주소(WebSocket).
 * - 빌드할 때 VITE_SERVER_URL 로 정한다. 출시 빌드는 반드시 wss:// (안드로이드는 암호화 안 된 ws:// 를 막는다)
 * - 개발: 주소창에 ?server=ws://... 로 바꿔 볼 수 있다
 * - 없으면 페이지와 같은 호스트의 8787 포트(`npm run server`)
 */
export function serverUrl(): string {
  const q = new URLSearchParams(location.search).get('server');
  if (q) return q;
  const env = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (env) return env;
  const secure = location.protocol === 'https:';
  return `${secure ? 'wss' : 'ws'}://${location.hostname || 'localhost'}:8787/ws`;
}

/**
 * 개인정보처리방침 주소(Play 정책상 앱 안에서도 열 수 있어야 한다).
 * 게임 서버(deploy/, Caddy)가 같은 도메인의 /privacy 로 보여 주므로 wss://도메인/ws 면 https://도메인/privacy.
 * 다른 곳에 올렸다면 VITE_PRIVACY_URL 로 정한다. 개발 서버(ws://)에서는 없음
 */
export function privacyUrl(): string | null {
  const env = import.meta.env.VITE_PRIVACY_URL as string | undefined;
  if (env) return env;
  const ws = serverUrl();
  if (!ws.startsWith('wss://')) return null;
  try {
    return new URL('/privacy', ws.replace(/^wss:/, 'https:')).href;
  } catch {
    return null;
  }
}

/**
 * 자동 업데이트 안내 파일(latest.json) 주소. src/platform/updater.ts 가 앱을 켤 때 읽는다.
 * 게임 서버(deploy/, Caddy)가 같은 도메인의 /app/ 에서 업데이트 묶음을 내주므로 wss://도메인/ws 면 https://도메인/app/latest.json.
 * 다른 곳에 올렸다면 VITE_UPDATE_URL 로 정한다(https 만). 개발 서버(ws://)에서는 없음 → 업데이트 확인을 하지 않는다
 */
export function updateUrl(): string | null {
  const env = import.meta.env.VITE_UPDATE_URL as string | undefined;
  if (env) return env;
  const ws = serverUrl();
  if (!ws.startsWith('wss://')) return null;
  try {
    return new URL('/app/latest.json', ws.replace(/^wss:/, 'https:')).href;
  } catch {
    return null;
  }
}
