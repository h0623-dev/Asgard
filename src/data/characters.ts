/**
 * 수집 캐릭터(크레이지아케이드 캐릭터 중 세계관 문서에 이름이 있는 10명).
 * 이름과 설명은 theme.ts, 여기에는 수치만 둔다.
 */
export type CharacterId = 'dao' | 'bazzi' | 'dizni' | 'marid' | 'uni' | 'kephi' | 'sue' | 'ethi' | 'mos' | 'lodumani';
export type Rarity = 'common' | 'rare' | 'legend';

/**
 * 고유 특성
 * - multi: 물풍선 +n
 * - swift: 이동 속도 ×(1+n)
 * - strong: 피해 ×(1+n)  (기본 공격력에 이미 반영된 캐릭터도 있음)
 * - cheer: 파티 전체 피해 +n
 * - lucky: 파티 전체 골드 +n
 * - tough: 체력 ×(1+n), 몬스터가 먼저 노림
 * - heal: 파티 전체 초당 최대 체력의 n 회복
 * - expert: 물줄기 +1, 심지 시간 ×(1-n)
 * - chain: 연쇄 폭발 피해 +n
 * - captain: 물풍선 +1, 물줄기 +1
 */
export type Trait = 'multi' | 'swift' | 'strong' | 'cheer' | 'lucky' | 'tough' | 'heal' | 'expert' | 'chain' | 'captain';

export interface CharacterDef {
  id: CharacterId;
  rarity: Rarity;
  /** Lv1 물풍선 1개 피해 */
  atk: number;
  /** Lv1 체력 */
  hp: number;
  /** 기본 이동 속도(칸/초) */
  speed: number;
  trait: Trait;
  traitValue: number;
  /** 원본 크레이지아케이드 캐릭터 코드(그림) */
  code: string;
}

export const CHARACTERS: readonly CharacterDef[] = [
  { id: 'dao', rarity: 'common', atk: 10, hp: 100, speed: 3.2, trait: 'multi', traitValue: 1, code: 'C00' },
  { id: 'bazzi', rarity: 'common', atk: 9, hp: 90, speed: 3.2, trait: 'swift', traitValue: 0.3, code: 'C06' },
  { id: 'uni', rarity: 'common', atk: 8, hp: 85, speed: 3.2, trait: 'lucky', traitValue: 0.15, code: 'C02' },
  { id: 'kephi', rarity: 'common', atk: 8, hp: 120, speed: 2.9, trait: 'tough', traitValue: 0.8, code: 'C07' },
  { id: 'dizni', rarity: 'rare', atk: 14, hp: 110, speed: 3.2, trait: 'strong', traitValue: 0.25, code: 'C01' },
  { id: 'marid', rarity: 'rare', atk: 10, hp: 105, speed: 3.2, trait: 'cheer', traitValue: 0.2, code: 'C04' },
  { id: 'sue', rarity: 'rare', atk: 9, hp: 110, speed: 3.2, trait: 'heal', traitValue: 0.03, code: 'C08' },
  { id: 'ethi', rarity: 'legend', atk: 16, hp: 110, speed: 3.2, trait: 'expert', traitValue: 0.25, code: 'C05' },
  { id: 'mos', rarity: 'legend', atk: 15, hp: 115, speed: 3.2, trait: 'chain', traitValue: 0.6, code: 'C03' },
  { id: 'lodumani', rarity: 'legend', atk: 18, hp: 140, speed: 3.0, trait: 'captain', traitValue: 1, code: 'C14' },
];

export const CHARACTER_BY_ID = Object.fromEntries(CHARACTERS.map((c) => [c.id, c])) as Record<CharacterId, CharacterDef>;
export const CHARACTER_IDS = CHARACTERS.map((c) => c.id);

/** 처음부터 가진 캐릭터 */
export const STARTER_CHARACTERS: CharacterId[] = ['dao', 'bazzi'];
export const PARTY_SIZE = 4;

/** 뽑기 등급 확률(합 1). 화면에 그대로 공개한다. */
export const RARITY_RATE: Record<Rarity, number> = { common: 0.7, rare: 0.25, legend: 0.05 };
export const SUMMON_COST_1 = 30;
export const SUMMON_COST_10 = 270;

/** 별 등급(1~5). 다음 별까지 필요한 조각, 별마다 능력치 배율 */
export const MAX_STAR = 5;
export const SHARDS_FOR_NEXT_STAR = [0, 2, 4, 8, 16]; // index = 현재 별
export const starMultiplier = (star: number) => 1 + 0.5 * (star - 1);
