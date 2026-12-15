/**
 * 프로젝트 전역 설정.
 * 랩 트랙 관련 표기(콘텐츠 고유번호, IP 표기 문구)는 반드시 이 파일 한 곳에서만 관리한다.
 */
export const GAME_TITLE = '아스가르드 디펜스 (가제)';
export const GAME_VERSION = '0.1.0';

/** NEXON Replay 랩 트랙에서 발급받은 콘텐츠 고유번호 */
export const CONTENT_ID = 'RL-26G-BH-ZC251-5';

/**
 * IP 권리 표기 문구.
 * TODO: 랩 트랙 가이드(노션)의 공식 표기 문구로 교체할 것. 임의 문구를 쓰지 말 것.
 */
export const IP_CREDIT_TEXT = '[IP 권리 표기 문구 — 랩 트랙 가이드 확인 후 입력]';

/** 저장 데이터 키 / 버전 */
export const SAVE_KEY = 'asgard-idle-defense/save';
export const SAVE_VERSION = 1;

/** 오프라인(방치) 보상 */
export const OFFLINE_MAX_SECONDS = 8 * 60 * 60;
export const OFFLINE_MIN_SECONDS = 60;
export const OFFLINE_EFFICIENCY = 0.5;

/** 시뮬레이션 고정 스텝(초) */
export const SIM_STEP = 1 / 30;
