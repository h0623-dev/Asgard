export type UpgradeId = 'fortress' | 'gold' | 'crit' | 'haste';

export interface UpgradeDef {
  id: UpgradeId;
  baseCost: number;
  costGrowth: number;
  /** 최대 레벨 (없으면 무제한) */
  maxLevel?: number;
}

export const UPGRADES: readonly UpgradeDef[] = [
  { id: 'fortress', baseCost: 20, costGrowth: 1.17 },
  { id: 'gold', baseCost: 60, costGrowth: 1.22 },
  { id: 'crit', baseCost: 120, costGrowth: 1.25, maxLevel: 40 },
  { id: 'haste', baseCost: 200, costGrowth: 1.3, maxLevel: 30 },
];

export const UPGRADE_BY_ID: Record<UpgradeId, UpgradeDef> = Object.fromEntries(UPGRADES.map((u) => [u.id, u])) as Record<UpgradeId, UpgradeDef>;
export const UPGRADE_IDS: readonly UpgradeId[] = UPGRADES.map((u) => u.id);
