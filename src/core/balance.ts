/**
 * 모든 수치 공식. 바꾸면 tests/balance.test.ts(진행 곡선)를 돌려 확인한다.
 */
import { CHARACTER_BY_ID, starMultiplier, type CharacterId, type Rarity } from '../data/characters';
import { ITEM_BY_ID, type ItemId } from '../data/items';
import { GEAR_SLOTS, GEAR_STAT } from '../data/gear';
import { isBossStage, STAGES_PER_CHAPTER } from '../data/enemies';
import type { GameState } from './state';

// ── 스테이지 ─────────────────────────────────────
export const monsterHp = (stage: number) => 16 * Math.pow(1.25, stage - 1);
export const monsterDamage = (stage: number) => 5 * Math.pow(1.13, stage - 1);
export const monsterGold = (stage: number) => 3 * Math.pow(1.16, stage - 1);
export const boxGold = (stage: number) => monsterGold(stage) * 0.35;
export const MONSTER_ATTACK_INTERVAL = 1.0;
export const STAGE_TIME = 60;
export const BOSS_STAGE_TIME = 45;
/** 첫 클리어 보석 */
export const firstClearGems = (stage: number) => (isBossStage(stage) ? 30 : 2);
export const BOX_GEM_CHANCE = 0.01;
/** 상자에서 이번 스테이지만 쓰는 아이템이 나올 확률 */
export const BOX_ITEM_CHANCE = 0.08;
export const GEAR_DROP_CHANCE = 0.08;

export function monsterCount(stage: number): number {
  if (isBossStage(stage)) return 2;
  const inChapter = ((stage - 1) % STAGES_PER_CHAPTER) + 1;
  return 3 + Math.floor(inChapter / 3);
}
export const boxCount = (stage: number) => 9 + (stage % 4);

// ── 물풍선 ───────────────────────────────────────
export const STREAM_SECONDS = 0.5;
/** 몬스터가 캐릭터를 알아채고 쫓아오는 거리(칸) */
export const MONSTER_AGGRO = 6;
export const MAX_BALLOONS = 10;
export const MAX_POWER = 8;
export const TAP_MAX_CHARGES = 3;
export const TAP_RECHARGE_SECONDS = 2.5;
export const TAP_FUSE_SECONDS = 1.2;

// ── 강화 ─────────────────────────────────────────
export const itemCost = (id: ItemId, level: number) => Math.ceil(ITEM_BY_ID[id].baseCost * Math.pow(ITEM_BY_ID[id].costGrowth, level));
export const damageItemMul = (lv: number) => (1 + 0.2 * lv) * Math.pow(2, Math.floor(lv / 25));
export const goldItemMul = (lv: number) => 1 + 0.1 * lv;
export const speedItemMul = (lv: number) => 1 + 0.06 * lv;
export const fuseSeconds = (lv: number, expert: number) => Math.max(0.6, 1.5 * (1 - 0.06 * lv) * (1 - expert));

const LEVEL_COST_BASE: Record<Rarity, number> = { common: 10, rare: 14, legend: 20 };
export const characterLevelCost = (id: CharacterId, level: number) => Math.ceil(LEVEL_COST_BASE[CHARACTER_BY_ID[id].rarity] * Math.pow(1.12, level - 1));
export const levelMultiplier = (level: number) => (1 + 0.35 * (level - 1)) * Math.pow(2, Math.floor(level / 25));

// ── 환생 ─────────────────────────────────────────
export const REBIRTH_MIN_STAGE = 30;
export const rebirthStarsFor = (highestStage: number) =>
  highestStage < REBIRTH_MIN_STAGE ? 0 : Math.floor(Math.pow((highestStage - 20) / 10, 1.6));
export const rebirthMultiplier = (stars: number) => 1 + 0.1 * stars;

// ── 파티 능력치 ───────────────────────────────────
export interface FighterStats {
  id: CharacterId;
  atk: number;
  maxHp: number;
  /** 칸/초 */
  speed: number;
  balloons: number;
  power: number;
  fuse: number;
  tough: boolean;
}

export interface PartyStats {
  fighters: FighterStats[];
  goldMul: number;
  /** 연쇄 폭발 추가 피해 비율 */
  chainBonus: number;
  /** 초당 최대 체력 대비 회복 */
  healRate: number;
  /** 터치 물풍선 피해 */
  tapDamage: number;
  tapPower: number;
}

export function gearBonus(state: GameState, stat: 'atk' | 'hp' | 'gold'): number {
  let sum = 0;
  for (const slot of GEAR_SLOTS) {
    const g = state.gear.equipped[slot];
    if (g && GEAR_STAT[slot] === stat) sum += g.value;
  }
  return sum;
}

export function partyStats(state: GameState): PartyStats {
  const defs = state.party.map((id) => CHARACTER_BY_ID[id]);
  const sumTrait = (t: string) => defs.filter((d) => d.trait === t).reduce((a, d) => a + d.traitValue, 0);
  const cheer = sumTrait('cheer');
  const lucky = sumTrait('lucky');
  const rebirth = rebirthMultiplier(state.rebirthStars);
  const items = state.items;
  const atkGear = 1 + gearBonus(state, 'atk');
  const hpGear = 1 + gearBonus(state, 'hp');
  const fighters = defs.map((d): FighterStats => {
    const cs = state.roster[d.id];
    const mul = levelMultiplier(cs.level) * starMultiplier(cs.star);
    const expert = d.trait === 'expert' ? d.traitValue : 0;
    return {
      id: d.id,
      atk: d.atk * mul * damageItemMul(items.damage) * atkGear * rebirth * (1 + cheer) * (d.trait === 'strong' ? 1 + d.traitValue : 1),
      maxHp: d.hp * mul * hpGear * rebirth * (d.trait === 'tough' ? 1 + d.traitValue : 1),
      speed: d.speed * speedItemMul(items.speed) * (d.trait === 'swift' ? 1 + d.traitValue : 1),
      balloons: Math.min(MAX_BALLOONS, 2 + items.balloon + (d.trait === 'multi' || d.trait === 'captain' ? 1 : 0)),
      power: Math.min(MAX_POWER, 1 + items.power + (d.trait === 'expert' || d.trait === 'captain' ? 1 : 0)),
      fuse: fuseSeconds(items.fuse, expert),
      tough: d.trait === 'tough',
    };
  });
  const avgAtk = fighters.reduce((a, f) => a + f.atk, 0) / Math.max(1, fighters.length);
  return {
    fighters,
    goldMul: goldItemMul(items.gold) * (1 + lucky) * (1 + gearBonus(state, 'gold')) * rebirth,
    chainBonus: sumTrait('chain'),
    healRate: sumTrait('heal'),
    tapDamage: avgAtk,
    tapPower: Math.max(1, ...fighters.map((f) => f.power)),
  };
}

/** 한 스테이지를 깼을 때의 대략적인 골드(방치 보상, 분해 값 계산용) */
export function stageGoldEstimate(stage: number, goldMul: number): number {
  const mons = monsterCount(stage);
  const bossGold = isBossStage(stage) ? monsterGold(stage) * 12 : 0;
  return (mons * monsterGold(stage) + boxCount(stage) * 0.7 * boxGold(stage) + bossGold) * goldMul;
}
