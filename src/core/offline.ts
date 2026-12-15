import { partyStats, stageGoldEstimate } from './balance';
import type { GameState } from './state';
import { OFFLINE_EFFICIENCY, OFFLINE_MAX_SECONDS, OFFLINE_MIN_SECONDS } from '../config';

/** 스테이지 1회 처리에 걸리는 평균 시간 가정(초) */
const ESTIMATED_STAGE_SECONDS = 25;

export interface OfflineReward { seconds: number; gold: number }

/** 마지막 저장 이후 지난 시간에 대한 방치 보상. 시계를 되돌린 경우 등은 0. */
export function computeOfflineReward(state: GameState, now: number): OfflineReward {
  const elapsed = (now - state.lastSavedAt) / 1000;
  if (!Number.isFinite(elapsed) || elapsed < OFFLINE_MIN_SECONDS) return { seconds: 0, gold: 0 };
  const seconds = Math.min(elapsed, OFFLINE_MAX_SECONDS);
  // 안정적으로 반복할 수 있는 스테이지(현재 - 1) 기준
  const farmStage = Math.max(1, state.stage - 1);
  const perSecond = stageGoldEstimate(farmStage, partyStats(state).goldMul) / ESTIMATED_STAGE_SECONDS;
  return { seconds, gold: Math.floor(perSecond * seconds * OFFLINE_EFFICIENCY) };
}
