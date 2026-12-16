/**
 * 신고하기: 사유, 한도, 누적 제재.
 *
 * 앱에서 다른 이용자를 신고하면(채팅 이름·사람 보기·판의 사람 칸) 서버가 신고 기록을 저장소에 남긴다
 * (신고한 사람·신고된 사람 계정, 사유, 적은 글, 서버가 잠깐 가진 그 사람의 최근 채팅 글). 운영자는 /admin/reports 에서 본다.
 * 채팅·닉네임 신고는 판을 몇 판 한 서로 다른 이용자 여럿이 하루 안에 하면 저절로 제재한다(채팅 막기·손님 이름으로 바꾸기).
 * 누가 신고했는지는 신고된 사람에게 알리지 않는다.
 */
import { KST } from './ranking.ts';

export const REPORT_REASONS = ['chat', 'name', 'play', 'cheat', 'etc'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORT_REASON_NAMES: Record<ReportReason, string> = {
  chat: '욕설·비방·도배 채팅',
  name: '부적절한 닉네임',
  play: '판 방해(일부러 지기·나가기·시간 끌기)',
  cheat: '부정행위·버그 악용',
  etc: '그 밖의 문제',
};
export const isReportReason = (v: unknown): v is ReportReason => typeof v === 'string' && (REPORT_REASONS as readonly string[]).includes(v);

const HOUR = 3600_000;
const DAY = 24 * HOUR;
/** 신고에 적는 글 길이 */
export const REPORT_TEXT_MAX = 100;
/** 한 사람이 하루(24시간)에 보낼 수 있는 신고 수 */
export const REPORTS_PER_DAY = 10;
/** 같은 사람은 하루(24시간)에 한 번만 신고 */
export const REPORT_AGAIN_MS = DAY;
/** 신고 기록 보관 기간(개인정보처리방침과 맞춤) */
export const REPORT_KEEP_DAYS = 90;
/** 신고에 붙이는 신고된 사람의 최근 채팅 글: 최근 몇 줄, 얼마 동안 */
export const EVIDENCE_LINES = 10;
export const EVIDENCE_MS = 30 * 60_000;

/** 누적 제재: 이만큼 판을 한 이용자의 신고만 센다(새로 만든 계정 여럿으로 남을 제재하지 못하게) */
export const REPORTER_MIN_GAMES = 3;
/** 서로 다른 이용자 몇 명이 */
export const SANCTION_REPORTERS = 3;
/** 이 시간 안에 같은 사유(채팅·닉네임)로 신고하면 */
export const SANCTION_WINDOW_MS = DAY;
/** 채팅 신고 누적: 이만큼 채팅을 막는다 */
export const MUTE_MS = DAY;
/** 저절로 제재하는 사유 */
export const AUTO_SANCTION: readonly ReportReason[] = ['chat', 'name'];

/** 12/17 21:05(한국 시간) */
export function kstTime(at: number): string {
  const d = new Date(at + KST);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}

/** 채팅을 막은 동안 보여 주는 말 */
export const muteText = (until: number) => `신고가 여러 번 들어와 ${kstTime(until)}까지 채팅을 쓸 수 없어요`;

/** 신고에 적은 글 다듬기: 줄바꿈·제어 문자를 빼고 길이를 자른다 */
export function cleanReportText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, REPORT_TEXT_MAX);
}
