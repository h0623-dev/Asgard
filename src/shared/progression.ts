/**
 * 판 밖 성장: 캐릭터 모으기(뽑기)·레벨업·판 보상. 서버가 이 규칙으로 프로필을 바꾼다(클라이언트는 요청만).
 * 결제는 아직 없다. 넣게 되면 Google Play 결제만 쓴다(Lab Track 규정, 인게임 광고 금지).
 */
import { CHARACTERS, CHAR_IDS, MAX_LEVEL, type CharId, type Rarity } from './data.ts';
import type { TeamMember } from './rules.ts';

export interface Profile {
  id: string;
  name: string;
  coins: number;
  /** 가진 캐릭터와 레벨 */
  chars: Partial<Record<CharId, number>>;
  /** 출전 팀 3명: [공격, 수비, 작전] 자리 */
  team: CharId[];
  stats: { games: number; firsts: number };
  createdAt: number;
}

export const STARTER_TEAM: CharId[] = ['dizni', 'dao', 'bazzi'];
export const STARTING_COINS = 300;
export const SUMMON_COST = 200;
export const DUPLICATE_REFUND = 100;
export const RARITY_RATES: Record<Rarity, number> = { common: 0.6, rare: 0.32, legend: 0.08 };
export const RARITY_NAMES: Record<Rarity, string> = { common: '일반', rare: '희귀', legend: '전설' };
/** 개인전 순위별 코인(1~4등) */
export const PLACE_COINS = [100, 70, 50, 30];
/** 팀전: 이긴 편, 진 편 모두 같은 코인 */
export const TEAM_COINS = { win: 90, lose: 40 } as const;
/** 전투에서 이길 때마다 */
export const WIN_COINS = 5;
/** 상대 팀을 탈락시킬 때마다 */
export const KO_COINS = 10;

export function newProfile(id: string, name: string, now: number): Profile {
  return {
    id, name, coins: STARTING_COINS,
    chars: Object.fromEntries(STARTER_TEAM.map((c) => [c, 1])),
    team: [...STARTER_TEAM], stats: { games: 0, firsts: 0 }, createdAt: now,
  };
}

/** 저장된 프로필을 읽을 때 망가진 값 바로잡기 */
export function repairProfile(p: Profile): Profile {
  const chars: Partial<Record<CharId, number>> = {};
  for (const id of CHAR_IDS) {
    const lv = p.chars?.[id];
    if (typeof lv === 'number' && lv >= 1) chars[id] = Math.min(MAX_LEVEL, Math.floor(lv));
  }
  for (const id of STARTER_TEAM) chars[id] ??= 1;
  let team = (p.team ?? []).filter((id, i, a) => chars[id] && a.indexOf(id) === i);
  for (const id of STARTER_TEAM) if (team.length < 3 && !team.includes(id)) team.push(id);
  team = team.slice(0, 3);
  return {
    id: p.id, name: p.name, coins: Math.max(0, Math.floor(p.coins || 0)), chars, team,
    stats: { games: p.stats?.games ?? 0, firsts: p.stats?.firsts ?? 0 }, createdAt: p.createdAt ?? 0,
  };
}

export function teamOf(p: Profile): TeamMember[] {
  return p.team.map((id) => ({ id, level: p.chars[id] ?? 1 }));
}

/** 이름: 2~10자, 한글·영문·숫자·밑줄만 */
export function validName(name: string): boolean {
  return /^[가-힣A-Za-z0-9_]{2,10}$/.test(name);
}

export function levelCost(level: number): number {
  return Math.round(80 * Math.pow(1.5, level - 1));
}

export type ProfileResult = { ok: true; profile: Profile; note?: string; summoned?: { id: CharId; duplicate: boolean } } | { ok: false; error: string };

export function setTeam(p: Profile, team: CharId[]): ProfileResult {
  if (team.length !== 3 || new Set(team).size !== 3) return { ok: false, error: '서로 다른 캐릭터 3명을 골라 주세요' };
  if (team.some((id) => !p.chars[id])) return { ok: false, error: '가지고 있지 않은 캐릭터가 있습니다' };
  return { ok: true, profile: { ...p, team: [...team] } };
}

export function levelUp(p: Profile, id: CharId): ProfileResult {
  const lv = p.chars[id];
  if (!lv) return { ok: false, error: '가지고 있지 않은 캐릭터입니다' };
  if (lv >= MAX_LEVEL) return { ok: false, error: '최고 레벨입니다' };
  const cost = levelCost(lv);
  if (p.coins < cost) return { ok: false, error: '코인이 부족합니다' };
  return { ok: true, profile: { ...p, coins: p.coins - cost, chars: { ...p.chars, [id]: lv + 1 } } };
}

/** 캐릭터별 뽑기 확률(공개용) */
export function summonRates(): { id: CharId; rate: number }[] {
  return CHAR_IDS.map((id) => {
    const r = CHARACTERS[id].rarity;
    const same = CHAR_IDS.filter((c) => CHARACTERS[c].rarity === r).length;
    return { id, rate: RARITY_RATES[r] / same };
  });
}

/** rand: 0 이상 1 미만 */
export function summon(p: Profile, rand: number): ProfileResult {
  if (p.coins < SUMMON_COST) return { ok: false, error: '코인이 부족합니다' };
  let r = rand;
  let id: CharId = CHAR_IDS[0];
  for (const x of summonRates()) { r -= x.rate; id = x.id; if (r < 0) break; }
  const duplicate = !!p.chars[id];
  const coins = p.coins - SUMMON_COST + (duplicate ? DUPLICATE_REFUND : 0);
  const chars = duplicate ? p.chars : { ...p.chars, [id]: 1 };
  return { ok: true, profile: { ...p, coins, chars }, summoned: { id, duplicate } };
}

/** place: 개인전은 등수, 팀전은 이긴 편 1 · 진 편 2. team: 팀전인지 */
export interface MatchResult { place: number; wins: number; kos: number; team?: boolean }
export function matchCoins(r: MatchResult): number {
  const base = r.team ? (r.place === 1 ? TEAM_COINS.win : TEAM_COINS.lose) : (PLACE_COINS[r.place - 1] ?? 0);
  return base + r.wins * WIN_COINS + r.kos * KO_COINS;
}

export function applyMatch(p: Profile, r: MatchResult): { profile: Profile; coins: number } {
  const coins = matchCoins(r);
  return {
    coins,
    profile: { ...p, coins: p.coins + coins, stats: { games: p.stats.games + 1, firsts: p.stats.firsts + (r.place === 1 ? 1 : 0) } },
  };
}
