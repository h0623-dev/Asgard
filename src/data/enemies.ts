/**
 * 적 정의와 챕터 구성.
 * sprite 값은 scripts/boomhill/build_assets.py 의 MONSTERS 키와 같아야 한다.
 */
export type EnemyId =
  | 'pirate' | 'pirateFast' | 'pirateTank' | 'octopus'
  | 'pebble' | 'lizard' | 'stonehead' | 'golem'
  | 'fish' | 'bird' | 'goldfish' | 'seal'
  | 'kuo' | 'monkey' | 'sancho' | 'sandking';

export interface EnemyDef {
  id: EnemyId;
  /** 몬스터 아틀라스 키 */
  sprite: string;
  hpMul: number;
  /** 이동 속도(칸/초) */
  speed: number;
  dmgMul: number;
  rewardMul: number;
  /** 임시 도형 렌더 크기(칸 단위 반지름) */
  radius: number;
  boss?: boolean;
  color: number;
}

const basic = { hpMul: 1, speed: 0.9, dmgMul: 1, rewardMul: 1, radius: 0.4 };
const fast = { hpMul: 0.7, speed: 1.4, dmgMul: 0.8, rewardMul: 1, radius: 0.36 };
const tank = { hpMul: 1.8, speed: 0.65, dmgMul: 1.3, rewardMul: 1.5, radius: 0.46 };
const boss = { hpMul: 16, speed: 0.55, dmgMul: 3, rewardMul: 12, radius: 1.2, boss: true };

export const ENEMIES: readonly EnemyDef[] = [
  // 1장: 붐힐 항구 (문어해적단)
  { id: 'pirate', sprite: 'SM00', ...basic, color: 0x444a5a },
  { id: 'pirateFast', sprite: 'SM22', ...fast, color: 0xf0a040 },
  { id: 'pirateTank', sprite: 'SM01', ...tank, color: 0xd04040 },
  { id: 'octopus', sprite: 'BM00', ...boss, color: 0xd9534f },
  // 2장: 포레스트 (골렘)
  { id: 'pebble', sprite: 'SM16', ...basic, color: 0x9b8b70 },
  { id: 'lizard', sprite: 'SM05', ...fast, color: 0x4fbf6a },
  { id: 'stonehead', sprite: 'SM15', ...tank, color: 0xb8a888 },
  { id: 'golem', sprite: 'BM07', ...boss, color: 0x8a7a5a },
  // 3장: 남쪽 평원 (황제물개 군단)
  { id: 'fish', sprite: 'SM09', ...basic, color: 0x7ed957 },
  { id: 'bird', sprite: 'SM13', ...fast, color: 0x3a7bff },
  { id: 'goldfish', sprite: 'SM14', ...tank, color: 0xffcc33 },
  { id: 'seal', sprite: 'BM02', ...boss, color: 0x3b3bb8 },
  // 4장: 베거이 사막
  { id: 'kuo', sprite: 'S2_KUO', ...basic, color: 0x8a9a30 },
  { id: 'monkey', sprite: 'S2_MONKEY', ...fast, color: 0xcccccc },
  { id: 'sancho', sprite: 'S2_SANCHO', ...tank, color: 0x5aa83a },
  { id: 'sandking', sprite: 'S2_BM09', ...boss, color: 0xe0a030 },
];

export const ENEMY_BY_ID: Record<EnemyId, EnemyDef> = Object.fromEntries(ENEMIES.map((e) => [e.id, e])) as Record<EnemyId, EnemyDef>;

export type ChapterId = 'harbor' | 'forest' | 'plains' | 'desert';

export interface ChapterDef {
  id: ChapterId;
  /** [기본, 빠름, 단단함] */
  minions: readonly [EnemyId, EnemyId, EnemyId];
  boss: EnemyId;
}

/** 10스테이지마다 다음 장, 4장을 돌면 처음으로(수치는 계속 상승). 10번째 스테이지는 보스 */
export const CHAPTERS: readonly ChapterDef[] = [
  { id: 'harbor', minions: ['pirate', 'pirateFast', 'pirateTank'], boss: 'octopus' },
  { id: 'forest', minions: ['pebble', 'lizard', 'stonehead'], boss: 'golem' },
  { id: 'plains', minions: ['fish', 'bird', 'goldfish'], boss: 'seal' },
  { id: 'desert', minions: ['kuo', 'monkey', 'sancho'], boss: 'sandking' },
];

export const STAGES_PER_CHAPTER = 10;

export function chapterOf(stage: number): ChapterDef {
  return CHAPTERS[Math.floor((stage - 1) / STAGES_PER_CHAPTER) % CHAPTERS.length];
}

/** 화면 표기: 스테이지 23 → "3-3" */
export function stageLabel(stage: number): string {
  return `${Math.floor((stage - 1) / STAGES_PER_CHAPTER) + 1}-${((stage - 1) % STAGES_PER_CHAPTER) + 1}`;
}

export const isBossStage = (stage: number) => stage % STAGES_PER_CHAPTER === 0;
