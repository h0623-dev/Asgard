/** 밸런스 검증용 탐욕(greedy) 자동 플레이어 */
import { createInitialState, type GameState } from '../../src/core/state';
import { createBattle, step } from '../../src/core/sim';
import { createRng } from '../../src/core/rng';
import { buyHero, buyUpgrade, quoteHero, quoteUpgrade } from '../../src/core/economy';
import { HERO_IDS } from '../../src/data/heroes';
import { UPGRADE_IDS } from '../../src/data/upgrades';
import { SIM_STEP } from '../../src/config';

export interface BotLog { minute: number; wave: number; highest: number; gold: number; heroes: string }

/** 매 2초마다 가장 싼 구매를 반복, 30초마다 자동 진행을 다시 켠다(실제 유저 행동 근사). */
export function runBot(minutes: number, seed = 1): { state: GameState; log: BotLog[] } {
  const s = createInitialState(0);
  const b = createBattle(s);
  const rng = createRng(seed);
  const log: BotLog[] = [];
  const total = minutes * 60;
  let nextBuy = 0;
  let nextAuto = 30;
  let nextLog = 60;
  for (let t = 0; t < total; t += SIM_STEP) {
    step(s, b, SIM_STEP, rng);
    if (t >= nextBuy) {
      nextBuy += 2;
      for (let guard = 0; guard < 50; guard++) {
        let best: { cost: number; buy: () => boolean } | undefined;
        for (const id of HERO_IDS) {
          const q = quoteHero(s, id, 1);
          if (!q.maxed && (!best || q.nextCost < best.cost)) best = { cost: q.nextCost, buy: () => buyHero(s, id, 1) };
        }
        for (const id of UPGRADE_IDS) {
          const q = quoteUpgrade(s, id, 1);
          if (!q.maxed && (!best || q.nextCost < best.cost)) best = { cost: q.nextCost, buy: () => buyUpgrade(s, id, 1) };
        }
        if (!best || best.cost > s.gold || !best.buy()) break;
      }
    }
    if (t >= nextAuto) { nextAuto += 30; s.autoAdvance = true; }
    if (t >= nextLog) {
      nextLog += 60;
      log.push({ minute: Math.round(t / 60), wave: s.wave, highest: s.highestWave, gold: Math.floor(s.gold),
        heroes: HERO_IDS.map((id) => `${id[0]}${s.heroLevels[id]}`).join(' ') + ' | ' + UPGRADE_IDS.map((id) => `${id[0]}${s.upgrades[id]}`).join(' ') });
    }
  }
  return { state: s, log };
}
