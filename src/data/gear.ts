/** 장비(계정 공통 3칸). 이름은 theme.ts */
export type GearSlot = 'hat' | 'outfit' | 'trinket';
export type GearGrade = 0 | 1 | 2 | 3 | 4; // 일반, 고급, 희귀, 영웅, 전설

export interface Gear {
  id: number;
  slot: GearSlot;
  grade: GearGrade;
  /** 얻은 장(章) 단계. 높을수록 수치가 크다 */
  tier: number;
  /** 주 능력치 비율(예: 0.12 = +12%) */
  value: number;
}

export const GEAR_SLOTS: readonly GearSlot[] = ['hat', 'outfit', 'trinket'];
/** 슬롯별 주 능력치: 모자=피해, 옷=체력, 장신구=골드 */
export const GEAR_STAT: Record<GearSlot, 'atk' | 'hp' | 'gold'> = { hat: 'atk', outfit: 'hp', trinket: 'gold' };
/** 등급 확률(합 1) */
export const GEAR_GRADE_RATE: readonly number[] = [0.5, 0.3, 0.14, 0.05, 0.01];
export const GEAR_GRADE_MUL: readonly number[] = [1, 1.6, 2.5, 4, 6.5];
export const GEAR_INVENTORY_MAX = 30;

export function gearValue(grade: GearGrade, tier: number): number {
  return 0.06 * GEAR_GRADE_MUL[grade] * (1 + 0.35 * tier);
}

/** 분해 시 얻는 골드 */
export function gearSalvageGold(g: Gear, stageGold: number): number {
  return Math.ceil(stageGold * 2 * GEAR_GRADE_MUL[g.grade]);
}
