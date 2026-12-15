/**
 * 밸런스 공식 모음. 수치 튜닝은 이 파일과 src/data/* 에서만 한다.
 */
import { HERO_BY_ID, type HeroId } from '../data/heroes';
import { ENEMY_BY_ID, WAVES_PER_CHAPTER, chapterOf, type EnemyDef } from '../data/enemies';
import { UPGRADE_BY_ID, type UpgradeId } from '../data/upgrades';

/** 적이 멈춰서 성채를 공격하는 위치(필드 x) */
export const WALL_X = 12;
/** 적 스폰 위치 */
export const SPAWN_X = 100;
export const SPAWN_INTERVAL = 0.85;
export const ENEMY_ATTACK_INTERVAL = 1.0;
export const BOSS_EVERY = WAVES_PER_CHAPTER;
export const CRIT_MULTIPLIER = 2.5;

// ── 적 ──────────────────────────────────────────────
export const enemyBaseHp = (wave: number) => 8 * Math.pow(1.145, wave - 1);
export const enemyBaseDamage = (wave: number) => 3 * Math.pow(1.1, wave - 1);
export const enemyBaseReward = (wave: number) => 1.5 * Math.pow(1.135, wave - 1);

export const isBossWave = (wave: number) => wave % BOSS_EVERY === 0;

/**
 * 웨이브 구성(스폰 순서대로의 적 종류). 결정적(deterministic)이다.
 * 챕터 안에서 기본형으로 시작해 3웨이브부터 빠른 적, 6웨이브부터 단단한 적이 섞인다.
 */
export function waveComposition(wave: number): EnemyDef[] {
  const ch = chapterOf(wave);
  const inChapter = ((wave - 1) % WAVES_PER_CHAPTER) + 1;
  const pool = ch.minions.slice(0, inChapter >= 6 ? 3 : inChapter >= 3 ? 2 : 1).map((id) => ENEMY_BY_ID[id]);
  const boss = isBossWave(wave);
  const count = boss ? 6 : Math.min(6 + Math.floor((wave - 1) / 2), 18);
  const list: EnemyDef[] = [];
  for (let i = 0; i < count; i++) list.push(pool[(i * 7 + wave) % pool.length]);
  if (boss) list.push(ENEMY_BY_ID[ch.boss]);
  return list;
}

/** 웨이브 전체 처치 시 기본 골드(골드 보너스 제외) — 오프라인 보상 추정에 사용 */
export function waveGold(wave: number): number {
  const base = enemyBaseReward(wave);
  return waveComposition(wave).reduce((sum, e) => sum + base * e.rewardMul, 0);
}

// ── 영웅 ────────────────────────────────────────────
/** 25레벨마다 피해 2배 */
export const milestoneMultiplier = (level: number) => Math.pow(2, Math.floor(level / 25));

export function heroDamage(id: HeroId, level: number): number {
  if (level <= 0) return 0;
  return HERO_BY_ID[id].baseDamage * level * milestoneMultiplier(level);
}

/** level → level+1 비용. level 0이면 영입 비용 */
export function heroLevelCost(id: HeroId, level: number): number {
  const def = HERO_BY_ID[id];
  if (level <= 0) return def.unlockCost;
  return def.baseCost * Math.pow(def.costGrowth, level - 1);
}

/** 사제: 아군 공격력 보너스(배율), 초당 성채 회복 비율 */
export const priestDamageBonus = (level: number) => (level > 0 ? 0.1 + 0.02 * (level - 1) : 0);
export const priestHealRatio = (level: number) => (level > 0 ? Math.min(0.01 + 0.0005 * (level - 1), 0.05) : 0);

// ── 강화 ────────────────────────────────────────────
export function upgradeCost(id: UpgradeId, level: number): number {
  const def = UPGRADE_BY_ID[id];
  return def.baseCost * Math.pow(def.costGrowth, level);
}

export const fortressMaxHp = (fortressLevel: number) => 120 * Math.pow(1.15, fortressLevel);
export const goldMultiplier = (goldLevel: number) => 1 + 0.08 * goldLevel;
export const critChance = (critLevel: number) => Math.min(critLevel, 40) * 0.01;
export const attackSpeedMultiplier = (hasteLevel: number) => 1 + 0.03 * Math.min(hasteLevel, 30);
