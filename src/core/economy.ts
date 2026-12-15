/** 골드/보석/환생 재화로 하는 모든 구매 */
import { characterLevelCost, itemCost, rebirthStarsFor, REBIRTH_MIN_STAGE } from './balance';
import type { GameState } from './state';
import { ITEM_BY_ID, ITEM_IDS, type ItemId } from '../data/items';
import {
  CHARACTERS, CHARACTER_BY_ID, CHARACTER_IDS, MAX_STAR, PARTY_SIZE, RARITY_RATE, SHARDS_FOR_NEXT_STAR, STARTER_CHARACTERS,
  SUMMON_COST_1, SUMMON_COST_10, type CharacterId, type Rarity,
} from '../data/characters';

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

// ── 크아 아이템 강화 ─────────────────────────────
export function quoteItem(state: GameState, id: ItemId, mode: BuyMode): Quote {
  return quote(state.items[id], mode, state.gold, (lv) => itemCost(id, lv), ITEM_BY_ID[id].maxLevel);
}

export function buyItem(state: GameState, id: ItemId, mode: BuyMode): boolean {
  const q = quoteItem(state, id, mode);
  if (q.levels <= 0 || q.cost > state.gold) return false;
  state.gold -= q.cost;
  state.items[id] += q.levels;
  return true;
}

// ── 캐릭터 ─────────────────────────────────────
export function quoteLevel(state: GameState, id: CharacterId, mode: BuyMode): Quote {
  return quote(state.roster[id].level, mode, state.gold, (lv) => characterLevelCost(id, lv));
}

export function buyLevel(state: GameState, id: CharacterId, mode: BuyMode): boolean {
  if (!state.roster[id].owned) return false;
  const q = quoteLevel(state, id, mode);
  if (q.levels <= 0 || q.cost > state.gold) return false;
  state.gold -= q.cost;
  state.roster[id].level += q.levels;
  return true;
}

export function canStarUp(state: GameState, id: CharacterId): boolean {
  const c = state.roster[id];
  return c.owned && c.star < MAX_STAR && c.shards >= SHARDS_FOR_NEXT_STAR[c.star];
}

export function starUp(state: GameState, id: CharacterId): boolean {
  if (!canStarUp(state, id)) return false;
  const c = state.roster[id];
  c.shards -= SHARDS_FOR_NEXT_STAR[c.star];
  c.star += 1;
  return true;
}

/** 파티 넣기/빼기. 마지막 한 명은 뺄 수 없다 */
export function togglePartyMember(state: GameState, id: CharacterId): boolean {
  const at = state.party.indexOf(id);
  if (at >= 0) {
    if (state.party.length <= 1) return false;
    state.party.splice(at, 1);
    return true;
  }
  if (!state.roster[id].owned || state.party.length >= PARTY_SIZE) return false;
  state.party.push(id);
  return true;
}

// ── 뽑기 ───────────────────────────────────────
export interface SummonResult { id: CharacterId; isNew: boolean }

/** 공개용 확률표: 캐릭터별 확률 */
export function summonRates(): { id: CharacterId; rarity: Rarity; rate: number }[] {
  return CHARACTERS.map((c) => {
    const sameTier = CHARACTERS.filter((x) => x.rarity === c.rarity).length;
    return { id: c.id, rarity: c.rarity, rate: RARITY_RATE[c.rarity] / sameTier };
  });
}

export function summon(state: GameState, count: 1 | 10, rng: () => number): SummonResult[] | null {
  const cost = count === 10 ? SUMMON_COST_10 : SUMMON_COST_1;
  if (state.gems < cost) return null;
  state.gems -= cost;
  const rates = summonRates();
  const results: SummonResult[] = [];
  for (let n = 0; n < count; n++) {
    let roll = rng();
    let pickId = rates[rates.length - 1].id;
    for (const r of rates) {
      if (roll < r.rate) { pickId = r.id; break; }
      roll -= r.rate;
    }
    const c = state.roster[pickId];
    const isNew = !c.owned;
    if (isNew) {
      c.owned = true;
      if (state.party.length < PARTY_SIZE) state.party.push(pickId);
    } else c.shards += 1;
    results.push({ id: pickId, isNew });
  }
  state.stats.summons += count;
  return results;
}

// ── 환생 ───────────────────────────────────────
export const canRebirth = (state: GameState) => state.highestStage >= REBIRTH_MIN_STAGE;

/**
 * 처음 스테이지부터 다시 시작하는 대신 환생 별을 받는다.
 * 초기화: 스테이지, 골드, 아이템 강화, 캐릭터 레벨. 유지: 캐릭터(보유·별·조각), 장비, 보석, 환생 별.
 */
export function rebirth(state: GameState): number {
  if (!canRebirth(state)) return 0;
  const stars = rebirthStarsFor(state.highestStage);
  state.rebirthStars += stars;
  state.rebirths += 1;
  state.stage = 1;
  state.highestStage = 1;
  state.autoAdvance = true;
  state.gold = 0;
  for (const id of ITEM_IDS) state.items[id] = 0;
  for (const id of CHARACTER_IDS) state.roster[id].level = 1;
  return stars;
}

export { CHARACTER_BY_ID, STARTER_CHARACTERS };
