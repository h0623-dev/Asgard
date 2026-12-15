/** 밸런스 검증용 자동 플레이 봇: 시뮬레이션을 돌리면서 가장 싼 강화를 산다 */
import { createInitialState, type GameState } from '../../src/core/state';
import { applyPartyStats, createBattle, step, type Battle } from '../../src/core/sim';
import { createRng } from '../../src/core/rng';
import { buyItem, buyLevel, canRebirth, canStarUp, quoteItem, quoteLevel, rebirth, starUp, summon } from '../../src/core/economy';
import { ITEM_IDS } from '../../src/data/items';
import { CHARACTER_IDS, PARTY_SIZE, SUMMON_COST_1, CHARACTER_BY_ID } from '../../src/data/characters';
import { SIM_STEP } from '../../src/config';

export interface BotOptions {
  seed?: number;
  minutes: number;
  /** 몇 초마다 쇼핑할지 */
  shopEvery?: number;
  /** 환생을 시도할 최고 스테이지(없으면 환생 안 함) */
  rebirthAt?: number;
  state?: GameState;
}

export interface BotResult {
  state: GameState;
  battle: Battle;
  clears: number;
  fails: number;
  timeFails: number;
  koFails: number;
}

const RARITY_SCORE = { common: 1, rare: 2, legend: 3 } as const;

function shop(state: GameState, b: Battle, rng: () => number): void {
  let bought = false;
  // 뽑기와 별 올리기
  while (state.gems >= SUMMON_COST_1 && summon(state, 1, rng)) bought = true;
  for (const id of CHARACTER_IDS) while (canStarUp(state, id)) { starUp(state, id); bought = true; }
  // 파티: 등급과 별이 좋은 순으로 4명
  const owned = CHARACTER_IDS.filter((id) => state.roster[id].owned);
  owned.sort((a, c) => RARITY_SCORE[CHARACTER_BY_ID[c].rarity] * 10 + state.roster[c].star - (RARITY_SCORE[CHARACTER_BY_ID[a].rarity] * 10 + state.roster[a].star));
  const party = owned.slice(0, PARTY_SIZE);
  if (party.join() !== state.party.join()) { state.party = party; bought = true; }
  // 골드: 가장 싼 것부터
  for (let n = 0; n < 500; n++) {
    const opts: { cost: number; buy: () => boolean }[] = [];
    for (const id of ITEM_IDS) {
      const q = quoteItem(state, id, 1);
      if (!q.maxed) opts.push({ cost: q.nextCost * (id === 'damage' ? 1 : id === 'gold' ? 1.6 : 0.8), buy: () => buyItem(state, id, 1) });
    }
    for (const id of state.party) {
      const q = quoteLevel(state, id, 1);
      opts.push({ cost: q.nextCost, buy: () => buyLevel(state, id, 1) });
    }
    opts.sort((a, c) => a.cost - c.cost);
    if (!opts[0].buy()) break;
    bought = true;
  }
  if (bought) {
    applyPartyStats(state, b);
    state.autoAdvance = true;
  }
}

export function runBot(opts: BotOptions): BotResult {
  const rng = createRng(opts.seed ?? 1);
  const state = opts.state ?? createInitialState(0);
  let b = createBattle(state, rng);
  const shopEvery = opts.shopEvery ?? 10;
  const totalSteps = Math.round((opts.minutes * 60) / SIM_STEP);
  const shopSteps = Math.round(shopEvery / SIM_STEP);
  let clears = 0, timeFails = 0, koFails = 0;
  let sinceAuto = 0;
  for (let i = 0; i < totalSteps; i++) {
    step(state, b, SIM_STEP, rng);
    for (const ev of b.events) {
      if (ev.type === 'stageClear') clears++;
      if (ev.type === 'stageFail') ev.reason === 'time' ? timeFails++ : koFails++;
    }
    b.events.length = 0;
    if (i % shopSteps === 0) shop(state, b, rng);
    // 실패 후 반복 사냥 중이면 1분마다 다시 도전
    if (!state.autoAdvance && (sinceAuto += SIM_STEP) > 60) { state.autoAdvance = true; sinceAuto = 0; }
    if (opts.rebirthAt && state.highestStage >= opts.rebirthAt && canRebirth(state) && b.phase !== 'fighting') {
      rebirth(state);
      b = createBattle(state, rng);
    }
  }
  return { state, battle: b, clears, fails: timeFails + koFails, timeFails, koFails };
}
