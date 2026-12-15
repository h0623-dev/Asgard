import { goldMultiplier, waveGold } from './balance';
import type { GameState } from './state';
import { OFFLINE_EFFICIENCY, OFFLINE_MAX_SECONDS, OFFLINE_MIN_SECONDS } from '../config';

/** 웨이브 1회 처리에 걸리는 평균 시간 가정(초) */
const ESTIMATED_WAVE_SECONDS = 30;

export interface OfflineReward { seconds: number; gold: number }

/** 마지막 저장 이후 지난 시간에 대한 방치 보상. 시계를 되돌린 경우 등은 0. */
export function computeOfflineReward(state: GameState, now: number): OfflineReward {
  const elapsed = (now - state.lastSavedAt) / 1000;
  if (!Number.isFinite(elapsed) || elapsed < OFFLINE_MIN_SECONDS) return { seconds: 0, gold: 0 };
  const seconds = Math.min(elapsed, OFFLINE_MAX_SECONDS);
  // 안정적으로 반복 가능한 웨이브(현재 웨이브 - 1) 기준
  const farmWave = Math.max(1, state.wave - 1);
  const perSecond = (waveGold(farmWave) * goldMultiplier(state.upgrades.gold)) / ESTIMATED_WAVE_SECONDS;
  return { seconds, gold: Math.floor(perSecond * seconds * OFFLINE_EFFICIENCY) };
}
