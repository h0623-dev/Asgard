import { heroLevelCost, upgradeCost } from './balance';
import type { GameState } from './state';
import type { HeroId } from '../data/heroes';
import { UPGRADE_BY_ID, type UpgradeId } from '../data/upgrades';

export type BuyMode = 1 | 10 | 'max';

export interface Quote {
  /** 실제로 올릴 레벨 수 (0이면 구매 불가) */
  levels: number;
  cost: number;
  /** 다음 1레벨 비용 (표시용) */
  nextCost: number;
  maxed: boolean;
}

/** 비용 함수 costAt(level)을 따라 mode만큼(또는 가능한 만큼) 올릴 때의 견적 */
function quote(level: number, mode: BuyMode, gold: number, costAt: (lv: number) => number, maxLevel = Infinity): Quote {
  const maxed = level >= maxLevel;
  const nextCost = maxed ? Infinity : costAt(level);
  const target = mode === 'max' ? Infinity : mode;
  let levels = 0;
  let cost = 0;
  while (levels < target && level + levels < maxLevel && levels < 10000) {
    const c = costAt(level + levels);
    if (mode === 'max' && cost + c > gold) break;
    cost += c;
    levels++;
  }
  // x1/x10은 전체 금액이 모자라면 구매 불가로 본다.
  if (mode !== 'max' && cost > gold) return { levels: 0, cost, nextCost, maxed };
  return { levels, cost, nextCost, maxed };
}

export function quoteHero(state: GameState, id: HeroId, mode: BuyMode): Quote {
  const level = state.heroLevels[id];
  // 영입(Lv0→1)은 항상 1레벨 단위
  if (level === 0) return quote(0, 1, state.gold, (lv) => heroLevelCost(id, lv), 1);
  return quote(level, mode, state.gold, (lv) => heroLevelCost(id, lv));
}

export function quoteUpgrade(state: GameState, id: UpgradeId, mode: BuyMode): Quote {
  return quote(state.upgrades[id], mode, state.gold, (lv) => upgradeCost(id, lv), UPGRADE_BY_ID[id].maxLevel);
}

export function buyHero(state: GameState, id: HeroId, mode: BuyMode): boolean {
  const q = quoteHero(state, id, mode);
  if (q.levels <= 0 || q.cost > state.gold) return false;
  state.gold -= q.cost;
  state.heroLevels[id] += q.levels;
  return true;
}

export function buyUpgrade(state: GameState, id: UpgradeId, mode: BuyMode): boolean {
  const q = quoteUpgrade(state, id, mode);
  if (q.levels <= 0 || q.cost > state.gold) return false;
  state.gold -= q.cost;
  state.upgrades[id] += q.levels;
  return true;
}
