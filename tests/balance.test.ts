import { describe, expect, it } from 'vitest';
import { runBot } from './helpers/bot';

/**
 * 밸런스 회귀 테스트: 탐욕 봇 기준 진행 속도가 의도 범위를 벗어나면 실패한다.
 * 수치를 바꿨다면 docs/02_게임기획서_GDD.md 의 '진행 곡선 목표'도 함께 갱신할 것.
 */
describe('진행 곡선', () => {
  const { log } = runBot(60);
  const at = (minute: number) => log.find((l) => l.minute === minute)!;

  it('10분: 웨이브 20~45', () => {
    expect(at(10).highest).toBeGreaterThanOrEqual(20);
    expect(at(10).highest).toBeLessThanOrEqual(45);
  });
  it('60분: 웨이브 70~150 (후반으로 갈수록 둔화)', () => {
    const w60 = log[log.length - 1].highest;
    expect(w60).toBeGreaterThanOrEqual(70);
    expect(w60).toBeLessThanOrEqual(150);
    const early = at(30).highest - at(10).highest;
    const late = w60 - at(40).highest;
    expect(late).toBeLessThan(early);
  });
  it('1시간 안에 모든 영웅을 영입한다', () => {
    expect(log[log.length - 1].heroes).not.toMatch(/\b[wamp]0\b/);
  });
});
