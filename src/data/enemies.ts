export type EnemyId = 'slime' | 'wolf' | 'goblin' | 'troll';

export interface EnemyDef {
  id: EnemyId;
  hpMul: number;
  /** 이동 속도(필드 단위/초) */
  speed: number;
  dmgMul: number;
  rewardMul: number;
  /** 렌더 크기(필드 단위) */
  radius: number;
  /** 이 웨이브부터 등장 */
  minWave: number;
  boss?: boolean;
  color: number;
}

export const ENEMIES: readonly EnemyDef[] = [
  { id: 'slime', hpMul: 1, speed: 11, dmgMul: 1, rewardMul: 1, radius: 2.6, minWave: 1, color: 0x7ed957 },
  { id: 'wolf', hpMul: 0.7, speed: 15, dmgMul: 0.8, rewardMul: 1, radius: 2.4, minWave: 3, color: 0x9aa3b5 },
  { id: 'goblin', hpMul: 1.6, speed: 7, dmgMul: 1.3, rewardMul: 1.5, radius: 2.8, minWave: 6, color: 0xc28a4a },
  { id: 'troll', hpMul: 14, speed: 4.5, dmgMul: 4, rewardMul: 15, radius: 5, minWave: 10, boss: true, color: 0x8e6bbf },
];

export const ENEMY_BY_ID: Record<EnemyId, EnemyDef> = Object.fromEntries(ENEMIES.map((e) => [e.id, e])) as Record<EnemyId, EnemyDef>;
