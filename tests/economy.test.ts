import { describe, expect, it } from 'vitest';
import { createInitialState } from '../src/core/state';
import { buyHero, buyUpgrade, quoteHero, quoteUpgrade } from '../src/core/economy';
import { heroLevelCost, upgradeCost } from '../src/core/balance';

describe('영웅 구매', () => {
  it('골드가 부족하면 실패하고 상태가 그대로다', () => {
    const s = createInitialState(0);
    expect(buyHero(s, 'warrior', 1)).toBe(false);
    expect(s.heroLevels.warrior).toBe(1);
  });
  it('x1 구매는 다음 레벨 비용만큼 차감', () => {
    const s = createInitialState(0);
    s.gold = 100;
    const cost = heroLevelCost('warrior', 1);
    expect(buyHero(s, 'warrior', 1)).toBe(true);
    expect(s.heroLevels.warrior).toBe(2);
    expect(s.gold).toBeCloseTo(100 - cost);
  });
  it('x10은 10레벨 전체 금액이 있어야 한다', () => {
    const s = createInitialState(0);
    let total = 0;
    for (let lv = 1; lv < 11; lv++) total += heroLevelCost('warrior', lv);
    s.gold = total - 0.01;
    expect(quoteHero(s, 'warrior', 10).levels).toBe(0);
    s.gold = total;
    expect(buyHero(s, 'warrior', 10)).toBe(true);
    expect(s.heroLevels.warrior).toBe(11);
  });
  it('MAX는 살 수 있는 만큼만', () => {
    const s = createInitialState(0);
    s.gold = heroLevelCost('warrior', 1) + heroLevelCost('warrior', 2) + 0.5;
    const q = quoteHero(s, 'warrior', 'max');
    expect(q.levels).toBe(2);
  });
  it('영입(Lv0→1)은 MAX여도 1레벨', () => {
    const s = createInitialState(0);
    s.gold = 1e9;
    expect(quoteHero(s, 'archer', 'max').levels).toBe(1);
    expect(buyHero(s, 'archer', 'max')).toBe(true);
    expect(s.heroLevels.archer).toBe(1);
  });
});

describe('강화 구매', () => {
  it('최대 레벨 제한', () => {
    const s = createInitialState(0);
    s.gold = 1e30;
    expect(buyUpgrade(s, 'crit', 'max')).toBe(true);
    expect(s.upgrades.crit).toBe(40);
    expect(quoteUpgrade(s, 'crit', 1).maxed).toBe(true);
    expect(buyUpgrade(s, 'crit', 1)).toBe(false);
  });
  it('비용 증가', () => {
    expect(upgradeCost('fortress', 1)).toBeGreaterThan(upgradeCost('fortress', 0));
  });
});
