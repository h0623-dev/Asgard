/**
 * 반짝 조각 상점(사용자 2026-12-18, 만렙 뒤 조각 쓰는 곳 기획안 ⑥).
 * - 최고 레벨(MAX_LEVEL) 캐릭터의 조각은 '반짝 조각'(Profile.sparks)으로 바뀌어 한곳에 모인다:
 *   뽑기·선물 코드에서 최고 레벨 캐릭터가 겹쳐 나올 때, 레벨업으로 최고 레벨이 될 때 남은 조각(src/shared/progression.ts).
 * - 뽑기 탭 안의 상점에서 쓴다. 파는 것:
 *   뽑기 1번(코인 없이, 한 주에 SPARK_SUMMON.perWeek 번), 원하는 캐릭터 조각(최고 레벨이 아닌 가진 캐릭터, 한 주에 SPARK_SHARD.perWeek 개),
 *   이번 주 꾸미기 WEEK_DECOS 개(매주 월요일 0시(한국 시간)에 바뀐다. 모두에게 같은 물건).
 * - 반짝 조각은 코인 뽑기·선물에서만 생긴다. 돈(다이아)으로 사거나 바꿀 수 없다.
 */
import { CHARACTERS, CHAR_IDS, MAX_LEVEL, type CharId } from './data.ts';
import { DECOS, DECO_IDS, canGetDeco, grantDeco, isCharKind, isDeco, isPart, type DecoId } from './deco.ts';
import { drawSummon, shardsToMax, type Profile, type ProfileResult, type SparkShop } from './progression.ts';
import { KST } from './ranking.ts';

/** 반짝 조각 상점의 뽑기 1번: 값과 한 주에 살 수 있는 횟수 */
export const SPARK_SUMMON = { price: 15, perWeek: 3 } as const;
/** 원하는 캐릭터 조각 1개: 값과 한 주에 살 수 있는 개수 */
export const SPARK_SHARD = { price: 3, perWeek: 20 } as const;
/** 이번 주 꾸미기 수: 장식 둘, 물풍선·주사위 하나, 이름표 하나 */
export const WEEK_DECOS = 4;

/** 꾸미기의 반짝 조각 값: 코인 값의 1/40(올림). 300코인 → 8개, 1,200코인 → 30개 */
export const sparkPrice = (id: DecoId) => Math.ceil(DECOS[id].price / 40);

const DAY = 86_400_000;

/** 그 주의 월요일(한국 시간) 'YYYY-MM-DD' */
export function weekOf(now: number): string {
  const day = Math.floor((now + KST) / DAY);
  const monday = day - ((day + 3) % 7); // 1970-01-01 은 목요일
  return new Date(monday * DAY).toISOString().slice(0, 10);
}

/** 그 주가 끝나는(다음 월요일 0시, 한국 시간) 시각 */
export function weekEnd(week: string): number {
  return Date.parse(`${week}T00:00:00Z`) - KST + 7 * DAY;
}

/** 글자의 FNV-1a 해시(주마다 꾸미기를 고를 때. 앱과 서버가 같은 값을 낸다) */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/** 이번 주 꾸미기: 장식(머리·등·손) 둘, 물풍선·주사위 하나, 이름표 하나 */
export function weekDecos(week: string): DecoId[] {
  const pools: DecoId[][] = [
    DECO_IDS.filter((id) => isPart(DECOS[id].kind)),
    DECO_IDS.filter((id) => isPart(DECOS[id].kind)),
    DECO_IDS.filter((id) => DECOS[id].kind === 'bomb' || DECOS[id].kind === 'dice'),
    DECO_IDS.filter((id) => DECOS[id].kind === 'plate'),
  ];
  const out: DecoId[] = [];
  pools.forEach((pool, i) => {
    let k = hash(`${week}:${i}`) % pool.length;
    while (out.includes(pool[k])) k = (k + 1) % pool.length;
    out.push(pool[k]);
  });
  return out.slice(0, WEEK_DECOS);
}

/** 이번 주에 산 횟수(주가 바뀌었으면 0부터) */
export function shopOf(p: Pick<Profile, 'sparkShop'>, now: number): SparkShop {
  const week = weekOf(now);
  return p.sparkShop?.week === week ? p.sparkShop : { week, summon: 0, shard: 0 };
}

/** 이번 주에 더 살 수 있는 뽑기 횟수·조각 수 */
export function sparkLeft(p: Pick<Profile, 'sparkShop'>, now: number): { summon: number; shard: number } {
  const s = shopOf(p, now);
  return { summon: Math.max(0, SPARK_SUMMON.perWeek - s.summon), shard: Math.max(0, SPARK_SHARD.perWeek - s.shard) };
}

/** 그 캐릭터가 최고 레벨까지 더 필요한 조각(가진 조각을 뺀 것. 없는 캐릭터·최고 레벨이면 0) */
export function shardNeed(p: Pick<Profile, 'chars' | 'shards'>, char: CharId): number {
  const lv = p.chars[char];
  if (!lv || lv >= MAX_LEVEL) return 0;
  return Math.max(0, shardsToMax(lv) - (p.shards[char] ?? 0));
}

const isChar = (c: unknown): c is CharId => typeof c === 'string' && (CHAR_IDS as readonly string[]).includes(c);
const NO_SPARKS = { ok: false, error: '반짝 조각이 부족합니다' } as const;

/** 반짝 조각으로 뽑기 1번. rand: 0 이상 1 미만 */
export function sparkSummon(p: Profile, rand: number, now: number): ProfileResult {
  const shop = shopOf(p, now);
  if (shop.summon >= SPARK_SUMMON.perWeek) return { ok: false, error: '이번 주 반짝 뽑기를 다 했어요. 월요일에 다시 열려요' };
  if (p.sparks < SPARK_SUMMON.price) return NO_SPARKS;
  const paid: Profile = { ...p, sparks: p.sparks - SPARK_SUMMON.price, sparkShop: { ...shop, summon: shop.summon + 1 } };
  return { ok: true, ...drawSummon(paid, rand) };
}

/** 반짝 조각으로 원하는 캐릭터 조각 n 개(최고 레벨까지 필요한 만큼만) */
export function sparkShard(p: Profile, char: unknown, n: unknown, now: number): ProfileResult {
  if (!isChar(char) || !p.chars[char]) return { ok: false, error: '가지지 않은 캐릭터입니다' };
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) return { ok: false, error: '살 개수를 골라 주세요' };
  if ((p.chars[char] ?? 0) >= MAX_LEVEL) return { ok: false, error: '최고 레벨 캐릭터는 조각이 더 필요 없어요' };
  const need = shardNeed(p, char);
  if (need <= 0) return { ok: false, error: '최고 레벨까지 올릴 조각이 이미 있어요' };
  if (n > need) return { ok: false, error: `최고 레벨까지 조각 ${need}개만 더 있으면 돼요` };
  const shop = shopOf(p, now);
  const left = SPARK_SHARD.perWeek - shop.shard;
  if (left <= 0) return { ok: false, error: '이번 주에 살 수 있는 조각을 다 샀어요. 월요일에 다시 열려요' };
  if (n > left) return { ok: false, error: `이번 주에는 조각 ${left}개까지 살 수 있어요` };
  const cost = n * SPARK_SHARD.price;
  if (p.sparks < cost) return NO_SPARKS;
  const profile: Profile = {
    ...p, sparks: p.sparks - cost, shards: { ...p.shards, [char]: (p.shards[char] ?? 0) + n }, sparkShop: { ...shop, shard: shop.shard + n },
  };
  return { ok: true, profile, note: `${CHARACTERS[char].name} 조각 ${n}개를 받았어요` };
}

/** 반짝 조각으로 이번 주 꾸미기 사기. 장식·물풍선·주사위는 char 에게(바로 입힌다), 이름표는 계정에 */
export function sparkDeco(p: Profile, id: unknown, char: unknown, now: number): ProfileResult {
  if (!isDeco(id)) return { ok: false, error: '없는 꾸미기입니다' };
  if (!weekDecos(weekOf(now)).includes(id)) return { ok: false, error: '이번 주 상점에 없는 꾸미기입니다' };
  const can = canGetDeco(p, id, isCharKind(DECOS[id].kind) ? char : undefined);
  if (can) return { ok: false, error: can };
  const price = sparkPrice(id);
  if (p.sparks < price) return NO_SPARKS;
  return grantDeco({ ...p, sparks: p.sparks - price }, id, char);
}
