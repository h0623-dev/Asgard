/**
 * 도감(원작 모바일판의 캐릭터 도감·인연 도감처럼).
 * - 캐릭터 도감: 10명 모두 보이고, 가진 캐릭터는 능력치·기술·소개를, 못 만난 캐릭터는 그림자와 얻는 곳을 보인다.
 *   처음 만난 캐릭터마다 한 번 '처음 만난 선물'(등급별 코인).
 * - 인연 도감: 인연(src/shared/bonds.ts) 모두와 효과·이야기. 인연의 캐릭터를 모두 모으면 한 번 '인연 선물'.
 * 받은 선물은 프로필 dex 에 'c:캐릭터' · 'b:인연' 으로 적는다(서버만 바꾼다).
 */
import { BOND_IDS, BONDS, type BondId } from './bonds.ts';
import { CHAR_IDS, CHARACTERS, type CharId, type Rarity } from './data.ts';
import type { Profile, ProfileResult } from './progression.ts';

/** 처음 만난 선물(등급별 코인) */
export const DEX_CHAR_COINS: Record<Rarity, number> = { common: 100, rare: 200, legend: 300 };
/** 인연의 캐릭터를 모두 모았을 때 */
export const DEX_BOND_COINS = 150;

export type DexKey = `c:${CharId}` | `b:${BondId}`;
export const dexChar = (id: CharId): DexKey => `c:${id}`;
export const dexBond = (id: BondId): DexKey => `b:${id}`;

/** 받을 수 있는 선물 하나: 무엇(key), 코인, 이름 */
export interface DexReward { key: DexKey; coins: number; label: string }

/** 인연의 캐릭터를 모두 가졌는지 */
export function bondComplete(p: Pick<Profile, 'chars'>, b: BondId): boolean {
  return BONDS[b].members.every((c) => !!p.chars[c]);
}

/** 지금 받을 수 있는 도감 선물(캐릭터 → 인연 차례) */
export function dexRewards(p: Pick<Profile, 'chars' | 'dex'>): DexReward[] {
  const got = new Set(p.dex);
  const out: DexReward[] = [];
  for (const c of CHAR_IDS) {
    if (p.chars[c] && !got.has(dexChar(c))) out.push({ key: dexChar(c), coins: DEX_CHAR_COINS[CHARACTERS[c].rarity], label: `${CHARACTERS[c].name} 처음 만난 선물` });
  }
  for (const b of BOND_IDS) {
    if (bondComplete(p, b) && !got.has(dexBond(b))) out.push({ key: dexBond(b), coins: DEX_BOND_COINS, label: `인연 '${BONDS[b].name}' 선물` });
  }
  return out;
}

const isKey = (v: unknown): v is DexKey => typeof v === 'string'
  && ((v.startsWith('c:') && (CHAR_IDS as readonly string[]).includes(v.slice(2))) || (v.startsWith('b:') && (BOND_IDS as readonly string[]).includes(v.slice(2))));

/** 저장된 dex 바로잡기(모르는 값·겹친 값 빼기) */
export function repairDex(v: unknown): DexKey[] {
  return Array.isArray(v) ? [...new Set(v.filter(isKey))] : [];
}

/** 도감 선물 받기: key 하나, 또는 'all'(받을 수 있는 것 모두) */
export function claimDex(p: Profile, key: unknown): ProfileResult {
  const ready = dexRewards(p);
  const pick = key === 'all' ? ready : ready.filter((r) => r.key === key);
  if (!pick.length) {
    if (key !== 'all' && isKey(key) && p.dex.includes(key)) return { ok: false, error: '이미 받은 선물이에요' };
    return { ok: false, error: key === 'all' ? '받을 선물이 없어요' : '아직 받을 수 없는 선물이에요' };
  }
  const coins = pick.reduce((s, r) => s + r.coins, 0);
  return {
    ok: true,
    profile: { ...p, coins: p.coins + coins, dex: [...p.dex, ...pick.map((r) => r.key)] },
    note: pick.length === 1 ? `${pick[0].label} ${coins}코인을 받았어요` : `도감 선물 ${pick.length}개, ${coins}코인을 받았어요`,
  };
}
