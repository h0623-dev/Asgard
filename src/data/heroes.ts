export type HeroId = 'warrior' | 'archer' | 'mage' | 'priest';
export type AttackKind = 'single' | 'splash' | 'support';

export interface HeroDef {
  id: HeroId;
  kind: AttackKind;
  /** Lv1 기준 1회 공격 피해 */
  baseDamage: number;
  /** 공격 간격(초) */
  attackInterval: number;
  /** 성벽 앞(WALL_X)에서부터의 사거리(필드 단위 0~100) */
  range: number;
  splashRadius?: number;
  /** 영입 비용(Lv0 → Lv1). 0이면 처음부터 보유 */
  unlockCost: number;
  /** 레벨업 기본 비용 / 증가율 */
  baseCost: number;
  costGrowth: number;
  /** 임시 그래픽 색상 */
  color: number;
}

export const HEROES: readonly HeroDef[] = [
  { id: 'warrior', kind: 'single', baseDamage: 6, attackInterval: 1.0, range: 26, unlockCost: 0, baseCost: 5, costGrowth: 1.1, color: 0xd9534f },
  { id: 'archer', kind: 'single', baseDamage: 4, attackInterval: 0.6, range: 86, unlockCost: 60, baseCost: 30, costGrowth: 1.11, color: 0x4fbf6a },
  { id: 'mage', kind: 'splash', baseDamage: 10, attackInterval: 1.8, range: 70, splashRadius: 11, unlockCost: 500, baseCost: 180, costGrowth: 1.12, color: 0x5b8def },
  { id: 'priest', kind: 'support', baseDamage: 0, attackInterval: 2.0, range: 0, unlockCost: 3000, baseCost: 900, costGrowth: 1.13, color: 0xf0c04e },
];

export const HERO_BY_ID: Record<HeroId, HeroDef> = Object.fromEntries(HEROES.map((h) => [h.id, h])) as Record<HeroId, HeroDef>;
export const HERO_IDS: readonly HeroId[] = HEROES.map((h) => h.id);
