/**
 * 랭크전·시즌·등급(서버와 앱이 같이 쓴다).
 * - 빠른 대전이 랭크전: 순위·승패에 따라 랭크 점수가 오르내린다. 방(친선전)과 연습은 점수가 바뀌지 않는다
 * - 시즌은 한 달(대한민국 시간 기준 매달 1일 0시에 바뀜). 시즌이 바뀌면 지난 시즌 등급만큼 코인을 주고,
 *   점수는 시작 점수 쪽으로 절반 돌아간다(softReset)
 * - 등급은 점수 구간으로 정한다(TIERS)
 */
import type { MatchKind } from './progression.ts';

export const RANK_START = 1000;
/** 개인전 순위별 점수(1~4등) */
export const RANK_PLACE = [24, 8, -8, -16];
/** 팀전: 이긴 편 / 진 편 */
export const RANK_TEAM = { win: 16, lose: -12 } as const;

export type TierId = 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond' | 'master';
export interface Tier { id: TierId; name: string; min: number; reward: number }
/** 점수 min 이상이면 그 등급. reward: 시즌이 끝날 때 받는 코인 */
export const TIERS: readonly Tier[] = [
  { id: 'bronze', name: '브론즈', min: 0, reward: 50 },
  { id: 'silver', name: '실버', min: 1050, reward: 100 },
  { id: 'gold', name: '골드', min: 1150, reward: 200 },
  { id: 'platinum', name: '플래티넘', min: 1300, reward: 300 },
  { id: 'diamond', name: '다이아몬드', min: 1500, reward: 400 },
  { id: 'master', name: '마스터', min: 1700, reward: 500 },
];

export function tierOf(points: number): Tier {
  let t = TIERS[0];
  for (const x of TIERS) if (points >= x.min) t = x;
  return t;
}

/** 대한민국 시간(UTC+9) */
export const KST = 9 * 3600_000;

/** 그때의 시즌: 'YYYY-MM'(대한민국 시간) */
export function seasonOf(now: number): string {
  const d = new Date(now + KST);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** '2026-12' → '2026년 12월 시즌' */
export function seasonName(season: string): string {
  const [y, m] = season.split('-');
  return y && m ? `${y}년 ${Number(m)}월 시즌` : '시즌';
}

/** 시즌이 끝나는 때(다음 달 1일 0시, 대한민국 시간) */
export function seasonEnd(season: string): number {
  const [y, m] = season.split('-').map(Number);
  return Date.UTC(y, m, 1) - KST; // Date.UTC 의 달은 0부터라 m 이 곧 다음 달
}

/**
 * 한 판의 랭크 점수 변화. place: 개인전 등수 / 팀전 1 이김 · 2 짐.
 * 다른 사람 없이 봇하고만 한 판은 절반(봇이 빈자리를 채우는 판으로 점수를 쉽게 올리지 못하게)
 */
export function rankDelta(place: number, team: boolean, otherHumans: number): number {
  const base = team ? (place === 1 ? RANK_TEAM.win : RANK_TEAM.lose) : (RANK_PLACE[place - 1] ?? RANK_PLACE[RANK_PLACE.length - 1]);
  return otherHumans > 0 ? base : Math.trunc(base / 2);
}

/** 새 시즌의 시작 점수: 지난 점수와 시작 점수의 가운데 */
export const softReset = (points: number): number => RANK_START + Math.trunc((points - RANK_START) / 2);

export const KIND_NAMES: Record<MatchKind, string> = { rank: '랭크전', room: '친선전', practice: '연습' };
