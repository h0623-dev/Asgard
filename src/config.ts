/**
 * 프로젝트 전역 설정.
 * 랩 트랙 관련 표기(콘텐츠 고유번호, IP 표기 문구)는 반드시 이 파일 한 곳에서만 관리한다.
 */
/** TODO: 정식 게임명 확정. 넥슨 공식작·후속작으로 오인될 이름(예: '크레이지아케이드 ○○')은 피한다. */
export const GAME_TITLE = '붐힐 물풍선 키우기 (가제)';
export const GAME_VERSION = '0.1.0';

// ── NEXON Replay 랩 트랙 필수 표기 (docs/reference/LabTrack_참가가이드_원문.md STEP 3) ──

/** 발급받은 콘텐츠 고유번호. 하이픈까지 그대로 한 줄로 표기해야 하며 줄이거나 바꿀 수 없다. */
export const CONTENT_ID = 'RL-26G-BH-ZC251-5';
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

/** 저장 데이터 키 / 버전 */
export const SAVE_KEY = 'boomhill-idle-defense/save';
/** 2: 스테이지 돌파형(물풍선 키우기). 1(디펜스 시제품) 저장은 새로 시작 */
export const SAVE_VERSION = 2;
/** 첫 시작 선물(뽑기 2회분) */
export const STARTING_GEMS = 60;

/** 오프라인(방치) 보상 */
export const OFFLINE_MAX_SECONDS = 8 * 60 * 60;
export const OFFLINE_MIN_SECONDS = 60;
export const OFFLINE_EFFICIENCY = 0.5;

/** 시뮬레이션 고정 스텝(초) */
export const SIM_STEP = 1 / 30;
