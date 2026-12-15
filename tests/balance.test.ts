/**
 * 진행 곡선 회귀 테스트: 가장 싼 강화를 사는 봇이 정해진 시간 안에 어디까지 가는지 본다.
 * 수치를 바꿔 이 테스트가 깨지면 docs/02_게임기획서.md 의 목표 곡선과 함께 다시 맞춘다.
 */
import { describe, expect, it } from 'vitest';
import { runBot } from './helpers/bot';
import { computeOfflineReward } from '../src/core/offline';
import { REBIRTH_MIN_STAGE } from '../src/core/balance';

describe('진행 곡선(봇)', () => {
  it('10분: 첫 보스(1-10)까지 온다, 15분: 넘는다', () => {
    for (const seed of [1, 2, 3]) {
      expect(runBot({ seed, minutes: 10 }).state.highestStage).toBeGreaterThanOrEqual(10);
      const r = runBot({ seed, minutes: 15 });
      expect(r.state.highestStage).toBeGreaterThan(10);
      expect(r.state.highestStage).toBeLessThan(30);
    }
  }, 30_000);
  it('60분: 환생이 열리지만 벽에 부딪힌다', () => {
    const r = runBot({ seed: 1, minutes: 60 });
    expect(r.state.highestStage).toBeGreaterThanOrEqual(REBIRTH_MIN_STAGE + 10);
    expect(r.state.highestStage).toBeLessThan(90);
    expect(r.fails).toBeGreaterThan(0);
  });
  it('환생하면 다음 회차가 더 빠르다', () => {
    const first = runBot({ seed: 4, minutes: 20 });
    const r = runBot({ seed: 4, minutes: 70, rebirthAt: 50 });
    expect(r.state.rebirths).toBeGreaterThanOrEqual(1);
    const second = runBot({ seed: 4, minutes: 20, state: { ...r.state, stage: 1, highestStage: 1 } });
    expect(second.state.highestStage).toBeGreaterThan(first.state.highestStage);
  }, 30_000);
});

describe('방치 보상', () => {
  it('1분 미만은 없고, 8시간에서 멈추고, 시계를 되돌리면 0', () => {
    const r = runBot({ seed: 1, minutes: 3 });
    const s = r.state;
    s.lastSavedAt = 0;
    expect(computeOfflineReward(s, 30_000).gold).toBe(0);
    const h1 = computeOfflineReward(s, 3600_000);
    const h8 = computeOfflineReward(s, 8 * 3600_000);
    const h20 = computeOfflineReward(s, 20 * 3600_000);
    expect(h1.gold).toBeGreaterThan(0);
    expect(Math.abs(h8.gold / (h1.gold * 8) - 1)).toBeLessThan(0.001);
    expect(h20.gold).toBe(h8.gold);
    expect(computeOfflineReward(s, -1000).gold).toBe(0);
  });
});
