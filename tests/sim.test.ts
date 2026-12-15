import { describe, expect, it } from 'vitest';
import { createInitialState, deserialize, serialize } from '../src/core/state';
import { createBattle, step } from '../src/core/sim';
import { createRng } from '../src/core/rng';
import { computeOfflineReward } from '../src/core/offline';
import { waveComposition, isBossWave } from '../src/core/balance';
import { OFFLINE_MAX_SECONDS, SIM_STEP } from '../src/config';

function run(seconds: number, s = createInitialState(0), seed = 1) {
  const b = createBattle(s);
  const rng = createRng(seed);
  for (let t = 0; t < seconds; t += SIM_STEP) step(s, b, SIM_STEP, rng);
  return { s, b };
}

describe('전투 시뮬레이션', () => {
  it('초반 웨이브는 기본 전사만으로 클리어하고 골드를 번다', () => {
    const { s } = run(60);
    expect(s.wave).toBeGreaterThan(1);
    expect(s.gold).toBeGreaterThan(0);
    expect(s.stats.kills).toBeGreaterThan(0);
  });

  it('같은 시드면 결과가 같다(결정적)', () => {
    const a = run(90, createInitialState(0), 7).s;
    const b = run(90, createInitialState(0), 7).s;
    expect(a).toEqual(b);
  });

  it('성채가 무너지면 한 웨이브 뒤로 물러나고 자동 진행을 끈다', () => {
    const s = createInitialState(0);
    s.wave = 40;
    s.highestWave = 40;
    run(120, s);
    expect(s.wave).toBeLessThan(40);
    expect(s.autoAdvance).toBe(false);
    expect(s.highestWave).toBe(40);
  });

  it('10웨이브마다 보스가 나온다', () => {
    expect(isBossWave(10)).toBe(true);
    expect(waveComposition(10).some((e) => e.boss)).toBe(true);
    expect(waveComposition(9).some((e) => e.boss)).toBe(false);
  });
});

describe('저장/불러오기', () => {
  it('왕복 직렬화', () => {
    const s = createInitialState(0);
    s.gold = 1234.5;
    s.wave = 17;
    s.highestWave = 20;
    s.heroLevels.mage = 3;
    s.upgrades.crit = 5;
    const loaded = deserialize(serialize(s, 999), 0);
    expect(loaded).toEqual({ ...s, lastSavedAt: 999 });
  });
  it('손상된 데이터는 기본값으로 복구', () => {
    expect(deserialize('{not json', 5).wave).toBe(1);
    const bad = deserialize(JSON.stringify({ gold: -5, wave: 'x', heroLevels: { warrior: 0, archer: NaN } }), 5);
    expect(bad.gold).toBe(0);
    expect(bad.wave).toBe(1);
    expect(bad.heroLevels.warrior).toBe(1);
    expect(bad.heroLevels.archer).toBe(0);
  });
});

describe('오프라인 보상', () => {
  it('1분 미만은 보상 없음, 최대 8시간 제한', () => {
    const s = createInitialState(0);
    s.wave = 10;
    expect(computeOfflineReward(s, 30_000).gold).toBe(0);
    const capped = computeOfflineReward(s, 100 * 3600 * 1000);
    expect(capped.seconds).toBe(OFFLINE_MAX_SECONDS);
    expect(capped.gold).toBeGreaterThan(0);
    expect(computeOfflineReward(s, 9 * 3600 * 1000).gold).toBe(capped.gold);
  });
  it('시계를 과거로 돌리면 보상 없음', () => {
    const s = createInitialState(10_000_000);
    expect(computeOfflineReward(s, 0).gold).toBe(0);
  });
});
