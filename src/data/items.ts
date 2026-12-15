/** 크레이지아케이드 아이템을 본뜬 골드 강화(계정 공통). 이름과 설명은 theme.ts */
export type ItemId = 'balloon' | 'power' | 'speed' | 'damage' | 'fuse' | 'gold';

export interface ItemDef {
  id: ItemId;
  baseCost: number;
  costGrowth: number;
  maxLevel: number;
}

export const ITEMS: readonly ItemDef[] = [
  { id: 'damage', baseCost: 15, costGrowth: 1.15, maxLevel: Infinity },
  { id: 'balloon', baseCost: 200, costGrowth: 7, maxLevel: 5 },
  { id: 'power', baseCost: 150, costGrowth: 6, maxLevel: 6 },
  { id: 'fuse', baseCost: 100, costGrowth: 3, maxLevel: 10 },
  { id: 'speed', baseCost: 80, costGrowth: 3, maxLevel: 8 },
  { id: 'gold', baseCost: 40, costGrowth: 1.2, maxLevel: Infinity },
];

export const ITEM_BY_ID = Object.fromEntries(ITEMS.map((i) => [i.id, i])) as Record<ItemId, ItemDef>;
export const ITEM_IDS = ITEMS.map((i) => i.id);
