import { describe, expect, it } from 'vitest';
import { CHARACTERS, CHAR_IDS, MAX_LEVEL, type CharId } from '../src/shared/data.ts';
import { DECOS } from '../src/shared/deco.ts';
import { giveGift } from '../src/shared/gift.ts';
import { DUPLICATE_SHARDS, newProfile, repairProfile, summon, summonRates, type Profile } from '../src/shared/progression.ts';
import {
  SPARK_SHARD, SPARK_SUMMON, WEEK_DECOS, shardNeed, shopOf, sparkDeco, sparkLeft, sparkPrice, sparkShard, sparkSummon, weekDecos, weekEnd, weekOf,
} from '../src/shared/sparks.ts';

/** 한국 시간 그 날 그 시각 */
const kst = (d: string, hm = '12:00') => Date.parse(`${d}T${hm}:00+09:00`);
const NOW = kst('2026-12-18'); // 금요일
/** 그 캐릭터가 나오는 rand */
function randFor(id: CharId): number {
  let acc = 0;
  for (const r of summonRates()) { if (r.id === id) return acc + r.rate / 2; acc += r.rate; }
  throw new Error(id);
}
const maxed = (p: Profile, ...ids: CharId[]): Profile => ({ ...p, chars: { ...p.chars, ...Object.fromEntries(ids.map((c) => [c, MAX_LEVEL])) } });

describe('spark shards', () => {
  it('turns shards of max-level characters into spark shards', () => {
    const p = maxed({ ...newProfile('a', 'x1', 0), coins: 1000 }, 'dao');
    const r = summon(p, randFor('dao'));
    expect(r.ok && r.summoned).toEqual({ id: 'dao', duplicate: true, shards: DUPLICATE_SHARDS.common, spark: true });
    expect(r.ok && r.profile.shards).toEqual({});
    expect(r.ok && r.profile.sparks).toBe(DUPLICATE_SHARDS.common);
    // 최고 레벨이 아니면 그대로 조각
    const b = summon(p, randFor('bazzi'));
    expect(b.ok && b.summoned).toEqual({ id: 'bazzi', duplicate: true, shards: DUPLICATE_SHARDS.common });
    expect(b.ok && b.profile.sparks).toBe(0);
    // 선물 코드도 같다
    const g = giveGift(p, { coins: 0, chars: ['dao'], decos: [] });
    expect(g.profile.sparks).toBe(DUPLICATE_SHARDS.common);
    expect(g.got).toEqual([`다오(이미 있어서 반짝 조각 ${DUPLICATE_SHARDS.common}개)`]);
  });

  it('moves shards left on max-level characters in old saves', () => {
    const old = { ...maxed(newProfile('a', 'x1', 0), 'dao'), shards: { dao: 12, bazzi: 4 }, sparks: 3 } as Partial<Profile>;
    const p = repairProfile(old as Profile);
    expect(p.shards).toEqual({ bazzi: 4 });
    expect(p.sparks).toBe(15);
    expect(repairProfile(p)).toEqual(p); // 한 번만 옮긴다
    delete old.sparks; delete old.sparkShop;
    const q = repairProfile(old as Profile);
    expect(q.sparks).toBe(12);
    expect(q.sparkShop).toEqual({ week: '', summon: 0, shard: 0 });
    expect(repairProfile({ ...p, sparks: -5, sparkShop: { week: '2026-12-14', summon: 2.7, shard: -1 } }).sparkShop).toEqual({ week: '2026-12-14', summon: 2, shard: 0 });
  });
});

describe('spark shop weeks', () => {
  it('starts weeks on Monday midnight in Korea', () => {
    expect(weekOf(NOW)).toBe('2026-12-14');
    expect(weekOf(kst('2026-12-20', '23:59'))).toBe('2026-12-14'); // 일요일 밤
    expect(weekOf(kst('2026-12-21', '00:00'))).toBe('2026-12-21'); // 월요일 0시
    expect(weekOf(kst('2026-12-14', '00:00'))).toBe('2026-12-14');
    expect(weekEnd('2026-12-14')).toBe(kst('2026-12-21', '00:00'));
  });

  it('picks the same decos for everyone each week and changes them', () => {
    const a = weekDecos('2026-12-14');
    expect(a).toHaveLength(WEEK_DECOS);
    expect(new Set(a).size).toBe(WEEK_DECOS);
    expect(a.map((id) => DECOS[id].kind).slice(2)).toEqual([expect.stringMatching(/^(bomb|dice)$/), 'plate']);
    expect(['head', 'back', 'hand']).toContain(DECOS[a[0]].kind);
    expect(['head', 'back', 'hand']).toContain(DECOS[a[1]].kind);
    expect(weekDecos('2026-12-14')).toEqual(a);
    const weeks = ['2026-12-21', '2026-12-28', '2027-01-04', '2027-01-11'].map((w) => weekDecos(w).join());
    expect(new Set([a.join(), ...weeks]).size).toBeGreaterThan(3);
  });

  it('prices decos at 1/40 of coins', () => {
    expect(sparkPrice('plate_rainbow')).toBe(8); // 300코인
    expect(sparkPrice('crown')).toBe(30); // 1,200코인
    expect(sparkPrice('fairy_wings')).toBe(38); // 1,500코인
  });
});

describe('spark shop', () => {
  const rich = (): Profile => ({ ...newProfile('a', 'x1', 0), sparks: 200 });

  it('sells a few summons a week', () => {
    let p = rich();
    for (let i = 0; i < SPARK_SUMMON.perWeek; i++) {
      const r = sparkSummon(p, randFor('uni'), NOW);
      expect(r.ok).toBe(true);
      if (r.ok) p = r.profile;
    }
    expect(p.sparks).toBe(200 - SPARK_SUMMON.perWeek * SPARK_SUMMON.price); // 우니는 최고 레벨이 아니라 반짝 조각이 생기지 않는다
    expect(p.chars.uni).toBe(1);
    expect(p.shards.uni).toBe(2 * DUPLICATE_SHARDS[CHARACTERS.uni.rarity]); // 두 번째부터는 조각
    expect(p.coins).toBe(newProfile('a', 'x1', 0).coins); // 코인은 쓰지 않는다
    expect(sparkLeft(p, NOW).summon).toBe(0);
    const more = sparkSummon(p, 0.5, NOW);
    expect(!more.ok && more.error).toMatch(/이번 주/);
    // 다음 주에는 다시
    const next = kst('2026-12-21', '00:00');
    expect(sparkLeft(p, next).summon).toBe(SPARK_SUMMON.perWeek);
    const r = sparkSummon(p, 0.5, next);
    expect(r.ok && r.profile.sparkShop).toEqual({ week: '2026-12-21', summon: 1, shard: 0 });
    const poor = sparkSummon({ ...newProfile('a', 'x1', 0), sparks: SPARK_SUMMON.price - 1 }, 0.5, NOW);
    expect(!poor.ok && poor.error).toBe('반짝 조각이 부족합니다');
  });

  it('sells shards of characters below max level, up to what they need', () => {
    const p = { ...rich(), chars: { ...rich().chars, dao: 9 }, shards: { dao: 4 } };
    expect(shardNeed(p, 'dao')).toBe(5);
    expect(shardNeed(p, 'bazzi')).toBe(40);
    expect(shardNeed(p, 'ethi')).toBe(0);
    const r = sparkShard(p, 'dao', 5, NOW);
    expect(r.ok && r.profile.shards.dao).toBe(9);
    expect(r.ok && r.profile.sparks).toBe(200 - 5 * SPARK_SHARD.price);
    expect(r.ok && r.note).toBe('다오 조각 5개를 받았어요');
    expect(r.ok && shopOf(r.profile, NOW).shard).toBe(5);
    const over = sparkShard(p, 'dao', 6, NOW);
    expect(!over.ok && over.error).toBe('최고 레벨까지 조각 5개만 더 있으면 돼요');
    expect(sparkShard(p, 'ethi', 1, NOW).ok).toBe(false); // 없는 캐릭터
    expect(sparkShard(maxed(p, 'bazzi'), 'bazzi', 1, NOW).ok).toBe(false); // 최고 레벨
    expect(sparkShard(p, 'bazzi', 0, NOW).ok).toBe(false);
    expect(sparkShard(p, 'bazzi', 1.5, NOW).ok).toBe(false);
    // 한 주에 SPARK_SHARD.perWeek 개까지
    const a = sparkShard(p, 'bazzi', SPARK_SHARD.perWeek, NOW);
    expect(a.ok).toBe(true);
    const b = a.ok ? sparkShard(a.profile, 'dizni', 1, NOW) : null;
    expect(b && !b.ok && b.error).toMatch(/이번 주/);
    const c = sparkShard(p, 'bazzi', SPARK_SHARD.perWeek + 1, NOW);
    expect(!c.ok && c.error).toBe(`이번 주에는 조각 ${SPARK_SHARD.perWeek}개까지 살 수 있어요`);
    const poor = sparkShard({ ...p, sparks: 2 }, 'bazzi', 1, NOW);
    expect(!poor.ok && poor.error).toBe('반짝 조각이 부족합니다');
  });

  it("sells this week's decos for a character or the account", () => {
    const [part, , bomb, plate] = weekDecos(weekOf(NOW));
    const p = rich();
    const r = sparkDeco(p, part, 'dao', NOW);
    expect(r.ok && r.profile.charDecos.dao).toEqual([part]);
    expect(r.ok && r.profile.wear.dao?.[DECOS[part].kind as 'head']).toBe(part); // 바로 입힌다
    expect(r.ok && r.profile.sparks).toBe(200 - sparkPrice(part));
    expect(r.ok && r.profile.coins).toBe(p.coins);
    if (r.ok) {
      const again = sparkDeco(r.profile, part, 'dao', NOW);
      expect(!again.ok && again.error).toMatch(/이미 있는/);
      expect(sparkDeco(r.profile, part, 'bazzi', NOW).ok).toBe(true); // 다른 캐릭터는 따로
    }
    expect(sparkDeco(p, part, undefined, NOW).ok).toBe(false); // 캐릭터를 골라야 한다
    expect(sparkDeco(p, part, 'ethi', NOW).ok).toBe(false); // 없는 캐릭터
    expect(sparkDeco(p, bomb, 'dizni', NOW).ok).toBe(true);
    const pl = sparkDeco(p, plate, undefined, NOW);
    expect(pl.ok && pl.profile.decos).toEqual([plate]);
    const other = Object.keys(DECOS).find((id) => !weekDecos(weekOf(NOW)).includes(id as never));
    const no = sparkDeco(p, other, 'dao', NOW);
    expect(!no.ok && no.error).toBe('이번 주 상점에 없는 꾸미기입니다');
    expect(sparkDeco(p, 'toString', 'dao', NOW).ok).toBe(false);
    const poor = sparkDeco({ ...p, sparks: 0 }, plate, undefined, NOW);
    expect(!poor.ok && poor.error).toBe('반짝 조각이 부족합니다');
  });

  it('needs 40 shards for each owned character at Lv.1 and none for the rest', () => {
    for (const id of CHAR_IDS) expect(shardNeed(newProfile('a', 'x1', 0), id)).toBe(newProfile('a', 'x1', 0).chars[id] ? 40 : 0);
  });
});
