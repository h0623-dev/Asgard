/**
 * 판 밖 성장: 캐릭터 모으기(뽑기)·레벨업·판 보상. 서버가 이 규칙으로 프로필을 바꾼다(클라이언트는 요청만).
 * 레벨업은 그 캐릭터의 조각으로 한다(사용자 2026-12-18). 조각은 뽑기·선물에서 이미 가진 캐릭터가 겹쳐 나오면 생긴다.
 * 최고 레벨 캐릭터의 조각은 '반짝 조각'이 되어 한곳에 모이고, 뽑기 탭의 반짝 조각 상점에서 쓴다(src/shared/sparks.ts, 사용자 2026-12-18).
 * 결제는 아직 없다. 넣게 되면 Google Play 결제만 쓴다(Lab Track 규정, 인게임 광고 금지).
 */
import { BOARD_IDS, CHARACTERS, CHAR_IDS, MAX_LEVEL, MODE_IDS, type BoardId, type CharId, type ModeId, type Rarity } from './data.ts';
import { emptyDaily, repairDaily, type AttendState, type DailyState, type Mail } from './daily.ts';
import { emptyDecoState, repairDecoState, type DecoState } from './deco.ts';
import { defaultDecks, repairDecks, type SavedDeck } from './deck.ts';
import { repairDex, type DexKey } from './dex.ts';
import { RANK_START, rankDelta, seasonOf, softReset, tierOf, type TierId } from './ranking.ts';
import { emptyStory, repairStory, type StoryProgress } from './story.ts';
import type { TeamMember } from './rules.ts';

/** 반짝 조각 상점에서 이번 주(week: 그 주 월요일, 한국 시간)에 산 횟수(src/shared/sparks.ts) */
export interface SparkShop { week: string; summon: number; shard: number }
/** 판의 종류: 랭크전(빠른 대전, 점수 변동) / 친선전(방) / 연습 */
export type MatchKind = 'rank' | 'room' | 'practice';
/** 판 방식별 기록. wins: 개인전 1등 · 팀전 이김 */
export interface ModeStats { games: number; wins: number }
/** 지난 판 한 줄. delta: 랭크 점수 변화(랭크전만). left: 판 도중에 나감 */
export interface MatchRecord { at: number; kind: MatchKind; mode: ModeId; board: BoardId; place: number; coins: number; delta?: number; left?: boolean }
/** 이번 시즌 랭크전. season 이 지금 시즌과 다르면 rollSeason 이 넘긴다 */
export interface RankState { season: string; points: number; games: number; wins: number; best: number }
/** 끝난 시즌 한 줄 */
export interface SeasonRecord { season: string; points: number; tier: TierId; games: number; wins: number; reward: number }

export interface Profile extends DecoState {
  id: string;
  name: string;
  coins: number;
  /** 다이아(현금으로 충전하거나 선물로 받는 재화, src/shared/wallet.ts) */
  gems: number;
  /** 가진 캐릭터와 레벨 */
  chars: Partial<Record<CharId, number>>;
  /** 캐릭터 조각(겹친 캐릭터에서 생긴다, 레벨업에 쓴다). 최고 레벨 캐릭터의 조각은 두지 않고 반짝 조각(sparks)으로 바꾼다 */
  shards: Partial<Record<CharId, number>>;
  /** 반짝 조각: 최고 레벨 캐릭터의 조각이 모인 것. 반짝 조각 상점에서 쓴다 */
  sparks: number;
  /** 반짝 조각 상점에서 이번 주에 산 횟수 */
  sparkShop: SparkShop;
  /** 출전 팀 3명: [공격, 수비, 작전] 자리 */
  team: CharId[];
  stats: { games: number; firsts: number; modes: Partial<Record<ModeId, ModeStats>> };
  createdAt: number;
  rank: RankState;
  /** 끝난 시즌(최근 SEASONS_MAX 개, 새것이 앞) */
  seasons: SeasonRecord[];
  /** 지난 판(최근 RECENT_MAX 판, 새것이 앞) */
  recent: MatchRecord[];
  /** 오늘의 미션(src/shared/daily.ts) */
  daily: DailyState;
  /** 출석 */
  attend: AttendState;
  /** 우편함(새것이 앞)과 우편 번호를 매기는 수 */
  mail: Mail[];
  mailSeq: number;
  /** 이미 받은 기념 선물 id */
  events: string[];
  /** 카드 덱(src/shared/deck.ts) DECK_SLOTS 칸과 판에 가져갈 칸 */
  decks: SavedDeck[];
  deckSlot: number;
  /** 튜토리얼을 끝까지 했는지(보상은 처음 한 번만, src/shared/tutorial.ts) */
  tutorial: boolean;
  /** 채팅 신고가 쌓여 이 시각까지 채팅을 막는다(0 이면 막지 않음, src/shared/report.ts) */
  mutedUntil: number;
  /** 받은 도감 선물('c:캐릭터' · 'b:인연', src/shared/dex.ts) */
  dex: DexKey[];
  /** 이야기 판 진행: 단계마다 받은 별, 연 별 상자(src/shared/story.ts) */
  story: StoryProgress;
  // 꾸미기(decos·wear·bomb·dice·plate)는 DecoState(src/shared/deco.ts)
}

export const RECENT_MAX = 20;
export const SEASONS_MAX = 12;

export const STARTER_TEAM: CharId[] = ['dizni', 'dao', 'bazzi'];
export const STARTING_COINS = 300;
export const SUMMON_COST = 200;
/** 선물로 받은 꾸미기가 이미 있을 때 대신 주는 코인(src/shared/gift.ts) */
export const DUPLICATE_REFUND = 100;
/** 이미 가진 캐릭터가 겹쳐 나오면 주는 그 캐릭터 조각(드물수록 많이: 만렙까지 일반 8번 · 희귀 4번 · 전설 2번) */
export const DUPLICATE_SHARDS: Record<Rarity, number> = { common: 5, rare: 10, legend: 20 };
/** 레벨업에 드는 그 캐릭터 조각: [i] 는 Lv.(i+1) → Lv.(i+2). 최고 레벨까지 모두 40개 */
export const LEVEL_SHARDS = [1, 2, 3, 3, 4, 5, 6, 7, 9];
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
    id, name, coins: STARTING_COINS, gems: 0,
    chars: Object.fromEntries(STARTER_TEAM.map((c) => [c, 1])), shards: {}, sparks: 0, sparkShop: { week: '', summon: 0, shard: 0 },
    team: [...STARTER_TEAM], stats: { games: 0, firsts: 0, modes: {} }, createdAt: now,
    rank: { season: '', points: RANK_START, games: 0, wins: 0, best: RANK_START }, seasons: [], recent: [],
    ...emptyDaily(), decks: defaultDecks(), deckSlot: 0, tutorial: false, mutedUntil: 0, dex: [], story: emptyStory(), ...emptyDecoState(),
  };
}

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : d);
const isMode = (v: unknown): v is ModeId => typeof v === 'string' && (MODE_IDS as readonly string[]).includes(v);
const isBoard = (v: unknown): v is BoardId => typeof v === 'string' && (BOARD_IDS as readonly string[]).includes(v);
const KINDS: readonly MatchKind[] = ['rank', 'room', 'practice'];

/** 저장된 프로필을 읽을 때 망가진 값 바로잡기 */
export function repairProfile(p: Profile): Profile {
  const chars: Partial<Record<CharId, number>> = {};
  for (const id of CHAR_IDS) {
    const lv = p.chars?.[id];
    if (typeof lv === 'number' && lv >= 1) chars[id] = Math.min(MAX_LEVEL, Math.floor(lv));
  }
  for (const id of STARTER_TEAM) chars[id] ??= 1;
  // 최고 레벨 캐릭터에 남은 조각(반짝 조각이 생기기 전 저장, 2026-12-18 전)은 반짝 조각으로 옮긴다
  const shards: Partial<Record<CharId, number>> = {};
  let sparks = Math.max(0, num(p.sparks));
  for (const id of CHAR_IDS) {
    const n = num(p.shards?.[id]);
    if (n <= 0) continue;
    if (chars[id] === MAX_LEVEL) sparks += n;
    else shards[id] = n;
  }
  const ss = p.sparkShop;
  const sparkShop: SparkShop = ss && typeof ss.week === 'string'
    ? { week: ss.week, summon: Math.max(0, num(ss.summon)), shard: Math.max(0, num(ss.shard)) }
    : { week: '', summon: 0, shard: 0 };
  let team = (p.team ?? []).filter((id, i, a) => chars[id] && a.indexOf(id) === i);
  for (const id of STARTER_TEAM) if (team.length < 3 && !team.includes(id)) team.push(id);
  team = team.slice(0, 3);
  const modes: Partial<Record<ModeId, ModeStats>> = {};
  for (const m of MODE_IDS) {
    const x = p.stats?.modes?.[m];
    if (x) modes[m] = { games: num(x.games), wins: num(x.wins) };
  }
  const r = p.rank;
  const rank: RankState = r && typeof r.season === 'string'
    ? { season: r.season, points: Math.max(0, num(r.points, RANK_START)), games: num(r.games), wins: num(r.wins), best: num(r.best, RANK_START) }
    : { season: '', points: RANK_START, games: 0, wins: 0, best: RANK_START };
  const recent = (Array.isArray(p.recent) ? p.recent : []).filter((x) => x && isMode(x.mode) && isBoard(x.board) && KINDS.includes(x.kind)).slice(0, RECENT_MAX)
    .map((x): MatchRecord => ({
      at: num(x.at), kind: x.kind, mode: x.mode, board: x.board, place: num(x.place, 1), coins: num(x.coins),
      ...(typeof x.delta === 'number' ? { delta: num(x.delta) } : {}), ...(x.left ? { left: true } : {}),
    }));
  const seasons = (Array.isArray(p.seasons) ? p.seasons : []).filter((x) => x && typeof x.season === 'string').slice(0, SEASONS_MAX)
    .map((x): SeasonRecord => ({ season: x.season, points: num(x.points), tier: tierOf(num(x.points)).id, games: num(x.games), wins: num(x.wins), reward: num(x.reward) }));
  return {
    id: p.id, name: p.name, coins: Math.max(0, Math.floor(p.coins || 0)), gems: Math.max(0, num(p.gems)), chars, shards, sparks, sparkShop, team,
    stats: { games: p.stats?.games ?? 0, firsts: p.stats?.firsts ?? 0, modes }, createdAt: p.createdAt ?? 0,
    rank, seasons, recent, ...repairDaily(p), ...repairDecks(p), tutorial: p.tutorial === true, mutedUntil: Math.max(0, num(p.mutedUntil)), dex: repairDex(p.dex), story: repairStory(p.story), ...repairDecoState({ ...p, chars }),
  };
}

/**
 * 시즌이 바뀌었으면 넘긴다: 지난 시즌에 랭크전을 했으면 기록을 남기고 등급 보상 코인을 주고, 점수를 절반 돌린다.
 * 바뀐 게 없으면 받은 프로필 그대로. ended: 이번에 끝난 시즌(보상을 알릴 때)
 */
export function rollSeason(p: Profile, now: number): { profile: Profile; ended?: SeasonRecord } {
  const season = seasonOf(now);
  const r = p.rank;
  if (r.season === season) return { profile: p };
  if (!r.season || r.games === 0) {
    const points = r.season ? softReset(r.points) : r.points;
    return { profile: { ...p, rank: { season, points, games: 0, wins: 0, best: Math.max(r.best, points) } } };
  }
  const tier = tierOf(r.points);
  const ended: SeasonRecord = { season: r.season, points: r.points, tier: tier.id, games: r.games, wins: r.wins, reward: tier.reward };
  const points = softReset(r.points);
  return {
    ended,
    profile: {
      ...p, coins: p.coins + tier.reward,
      seasons: [ended, ...p.seasons].slice(0, SEASONS_MAX),
      rank: { season, points, games: 0, wins: 0, best: r.best },
    },
  };
}


export function teamOf(p: Profile): TeamMember[] {
  return p.team.map((id) => ({ id, level: p.chars[id] ?? 1 }));
}

/** 이름: 2~10자, 한글·영문·숫자·밑줄만 */
export function validName(name: string): boolean {
  return /^[가-힣A-Za-z0-9_]{2,10}$/.test(name);
}

/** level 에서 다음 레벨로 올리는 데 드는 조각(최고 레벨이면 0) */
export function levelShards(level: number): number {
  return LEVEL_SHARDS[level - 1] ?? 0;
}

/** 지금 레벨에서 최고 레벨까지 더 드는 조각 */
export function shardsToMax(level: number): number {
  return LEVEL_SHARDS.slice(Math.max(0, level - 1)).reduce((a, b) => a + b, 0);
}

type ShardBag = Pick<Profile, 'shards' | 'sparks' | 'chars'>;

/** 그 캐릭터 조각 n 개를 넣는다. 최고 레벨 캐릭터면 반짝 조각으로(spark) */
export function addShards(p: ShardBag, id: CharId, n: number): { shards: Partial<Record<CharId, number>>; sparks: number; spark: boolean } {
  if (p.chars[id] === MAX_LEVEL) return { shards: p.shards, sparks: p.sparks + n, spark: true };
  return { shards: { ...p.shards, [id]: (p.shards[id] ?? 0) + n }, sparks: p.sparks, spark: false };
}

/** 겹친 캐릭터 하나를 조각으로 바꿔 넣는다(최고 레벨이면 반짝 조각으로). 받은 조각 수도 돌려준다 */
export function addDuplicate(p: ShardBag, id: CharId): { shards: Partial<Record<CharId, number>>; sparks: number; got: number; spark: boolean } {
  const got = DUPLICATE_SHARDS[CHARACTERS[id].rarity];
  return { ...addShards(p, id, got), got };
}

/** 뽑기 결과: duplicate 면 shards 만큼 그 캐릭터 조각을 받았다(spark: 최고 레벨이라 반짝 조각으로 받았다) */
export interface Summoned { id: CharId; duplicate: boolean; shards?: number; spark?: boolean }
export type ProfileResult = { ok: true; profile: Profile; note?: string; summoned?: Summoned } | { ok: false; error: string };

export function setTeam(p: Profile, team: CharId[]): ProfileResult {
  if (team.length !== 3 || new Set(team).size !== 3) return { ok: false, error: '서로 다른 캐릭터 3명을 골라 주세요' };
  if (team.some((id) => !p.chars[id])) return { ok: false, error: '가지고 있지 않은 캐릭터가 있습니다' };
  return { ok: true, profile: { ...p, team: [...team] } };
}

export function levelUp(p: Profile, id: CharId): ProfileResult {
  const lv = p.chars[id];
  if (!lv) return { ok: false, error: '가지고 있지 않은 캐릭터입니다' };
  if (lv >= MAX_LEVEL) return { ok: false, error: '최고 레벨입니다' };
  const cost = levelShards(lv);
  const have = p.shards[id] ?? 0;
  if (have < cost) return { ok: false, error: '조각이 부족합니다' };
  const shards = { ...p.shards, [id]: have - cost };
  const left = shards[id] ?? 0;
  // 최고 레벨이 되면 남은 조각은 반짝 조각으로
  const top = lv + 1 === MAX_LEVEL;
  if (!left || top) delete shards[id];
  const profile: Profile = { ...p, shards, sparks: p.sparks + (top ? left : 0), chars: { ...p.chars, [id]: lv + 1 } };
  return top && left ? { ok: true, profile, note: `최고 레벨! 남은 조각 ${left}개는 반짝 조각이 됐어요` } : { ok: true, profile };
}

/** 캐릭터별 뽑기 확률(공개용) */
export function summonRates(): { id: CharId; rate: number }[] {
  return CHAR_IDS.map((id) => {
    const r = CHARACTERS[id].rarity;
    const same = CHAR_IDS.filter((c) => CHARACTERS[c].rarity === r).length;
    return { id, rate: RARITY_RATES[r] / same };
  });
}

/** 캐릭터 하나 뽑기(값은 치르지 않는다: summon 은 코인, 반짝 조각 상점은 반짝 조각). rand: 0 이상 1 미만 */
export function drawSummon(p: Profile, rand: number): { profile: Profile; summoned: Summoned } {
  let r = rand;
  let id: CharId = CHAR_IDS[0];
  for (const x of summonRates()) { r -= x.rate; id = x.id; if (r < 0) break; }
  if (!p.chars[id]) return { profile: { ...p, chars: { ...p.chars, [id]: 1 } }, summoned: { id, duplicate: false } };
  const { shards, sparks, got, spark } = addDuplicate(p, id);
  return { profile: { ...p, shards, sparks }, summoned: { id, duplicate: true, shards: got, ...(spark ? { spark } : {}) } };
}

/** 코인으로 뽑기. rand: 0 이상 1 미만 */
export function summon(p: Profile, rand: number): ProfileResult {
  if (p.coins < SUMMON_COST) return { ok: false, error: '코인이 부족합니다' };
  return { ok: true, ...drawSummon({ ...p, coins: p.coins - SUMMON_COST }, rand) };
}

/**
 * place: 개인전은 등수, 팀전은 이긴 편 1 · 진 편 2. team: 팀전인지.
 * 기록(recent·판 방식별·랭크)을 남기려면 kind·mode·board·at 을 준다. otherHumans: 같은 판의 다른 사람 수(랭크 점수).
 * left: 판 도중에 나감 → 코인 없이 맨 끝 순위로 친다(랭크전이면 점수도 깎임)
 */
export interface MatchResult {
  place: number; wins: number; kos: number; team?: boolean;
  kind?: MatchKind; mode?: ModeId; board?: BoardId; at?: number; otherHumans?: number; left?: boolean;
}
export function matchCoins(r: MatchResult): number {
  const base = r.team ? (r.place === 1 ? TEAM_COINS.win : TEAM_COINS.lose) : (PLACE_COINS[r.place - 1] ?? 0);
  return base + r.wins * WIN_COINS + r.kos * KO_COINS;
}

/** ended: 판 도중 시즌이 바뀌어 지난 시즌 보상을 함께 받았을 때(랭크전) */
export function applyMatch(p: Profile, r: MatchResult): { profile: Profile; coins: number; delta?: number; ended?: SeasonRecord } {
  let coins = r.left ? 0 : matchCoins(r);
  if (r.kind === 'practice') coins = Math.floor(coins / 2); // 연습은 보상 절반
  const first = r.place === 1 && !r.left;
  let out: Profile = { ...p, coins: p.coins + coins, stats: { ...p.stats, games: p.stats.games + 1, firsts: p.stats.firsts + (first ? 1 : 0) } };
  if (!r.kind || !r.mode || !r.board) return { profile: out, coins };
  const now = r.at ?? Date.now();
  const ms = out.stats.modes[r.mode] ?? { games: 0, wins: 0 };
  out = { ...out, stats: { ...out.stats, modes: { ...out.stats.modes, [r.mode]: { games: ms.games + 1, wins: ms.wins + (first ? 1 : 0) } } } };
  let delta: number | undefined;
  let ended: SeasonRecord | undefined;
  if (r.kind === 'rank') {
    ({ profile: out, ended } = rollSeason(out, now)); // 판 도중에 시즌이 바뀌었으면 먼저 넘긴다(보상 코인도 여기서 들어간다)
    delta = rankDelta(r.place, !!r.team, r.otherHumans ?? 0);
    const points = Math.max(0, out.rank.points + delta);
    delta = points - out.rank.points;
    out = { ...out, rank: { ...out.rank, points, games: out.rank.games + 1, wins: out.rank.wins + (first ? 1 : 0), best: Math.max(out.rank.best, points) } };
  }
  const rec: MatchRecord = { at: now, kind: r.kind, mode: r.mode, board: r.board, place: r.place, coins, ...(delta !== undefined ? { delta } : {}), ...(r.left ? { left: true } : {}) };
  out = { ...out, recent: [rec, ...out.recent].slice(0, RECENT_MAX) };
  return { profile: out, coins, delta, ...(ended ? { ended } : {}) };
}
