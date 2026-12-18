import { describe, expect, it } from 'vitest';
import { CHAR_IDS } from '../src/shared/data.ts';
import {
  DUPLICATE_SHARDS, LEVEL_SHARDS, PLACE_COINS, SUMMON_COST, STARTING_COINS, applyMatch, levelShards, levelUp, matchCoins,
  newProfile, shardsToMax, repairProfile, setTeam, summon, summonRates, teamOf, validName, type Profile,
} from '../src/shared/progression.ts';
import { createRng } from '../src/shared/rng.ts';

describe('progression', () => {
  it('starts with three characters as a team and some coins', () => {
    const p = newProfile('a', '물풍선1', 0);
    expect(p.team).toEqual(['dizni', 'dao', 'bazzi']);
    expect(teamOf(p)).toEqual([{ id: 'dizni', level: 1 }, { id: 'dao', level: 1 }, { id: 'bazzi', level: 1 }]);
    expect(p.coins).toBe(STARTING_COINS);
  });

  it('publishes per-character summon rates that add up to 100%', () => {
    const rates = summonRates();
    expect(rates).toHaveLength(CHAR_IDS.length);
    expect(rates.reduce((a, r) => a + r.rate, 0)).toBeCloseTo(1, 10);
  });

  it('summons follow the published rates and turn duplicates into shards', () => {
    const rnd = createRng(5);
    const counts: Record<string, number> = {};
    const N = 40000;
    for (let i = 0; i < N; i++) {
      const r = summon({ ...newProfile('a', 'x1', 0), coins: 1000 }, rnd());
      if (!r.ok) throw new Error(r.error);
      counts[r.summoned!.id] = (counts[r.summoned!.id] ?? 0) + 1;
    }
    for (const { id, rate } of summonRates()) expect(Math.abs(counts[id] / N - rate)).toBeLessThan(0.01);
    const owned = summon({ ...newProfile('a', 'x1', 0), coins: SUMMON_COST }, 0);
    expect(owned.ok && owned.summoned).toEqual({ id: 'dao', duplicate: true, shards: DUPLICATE_SHARDS.common });
    expect(owned.ok && owned.profile.coins).toBe(0); // 코인은 돌려주지 않는다
    expect(owned.ok && owned.profile.shards).toEqual({ dao: DUPLICATE_SHARDS.common });
    expect(owned.ok && owned.profile.chars.dao).toBe(1); // 레벨은 그대로(조각으로 올린다)
    // 새 캐릭터는 조각 없이 Lv.1 로
    const fresh = summon({ ...newProfile('a', 'x1', 0), coins: SUMMON_COST }, 0.999999);
    expect(fresh.ok && fresh.summoned).toEqual({ id: 'lodumani', duplicate: false });
    expect(fresh.ok && fresh.profile.chars.lodumani).toBe(1);
    expect(fresh.ok && fresh.profile.shards).toEqual({});
    expect(summon({ ...newProfile('a', 'x1', 0), coins: 10 }, 0.5).ok).toBe(false);
  });

  it('levels up with the character shards, growing cost up to the cap', () => {
    expect(LEVEL_SHARDS).toHaveLength(9);
    expect(shardsToMax(1)).toBe(40);
    expect(shardsToMax(10)).toBe(0);
    // 만렙까지: 일반 8번 · 희귀 4번 · 전설 2번 겹치면 된다
    expect(Math.ceil(40 / DUPLICATE_SHARDS.common)).toBe(8);
    expect(Math.ceil(40 / DUPLICATE_SHARDS.rare)).toBe(4);
    expect(Math.ceil(40 / DUPLICATE_SHARDS.legend)).toBe(2);
    const none = levelUp(newProfile('a', 'x1', 0), 'dao');
    expect(!none.ok && none.error).toBe('조각이 부족합니다');
    let p: Profile = { ...newProfile('a', 'x1', 0), coins: 777, shards: { dao: 45, bazzi: 3 } };
    for (let lv = 1; lv < 10; lv++) {
      const before = p.shards.dao ?? 0;
      const r = levelUp(p, 'dao');
      expect(r.ok).toBe(true);
      if (r.ok) { expect(before - (r.profile.shards.dao ?? 0) - (r.profile.sparks - p.sparks)).toBe(levelShards(lv)); p = r.profile; }
      if (r.ok && lv === 9) expect(r.note).toBe('최고 레벨! 남은 조각 5개는 반짝 조각이 됐어요');
    }
    expect(p.chars.dao).toBe(10);
    expect(p.shards).toEqual({ bazzi: 3 }); // 최고 레벨이 되면 남은 조각은 반짝 조각으로
    expect(p.sparks).toBe(5);
    expect(p.coins).toBe(777); // 코인은 쓰지 않는다
    expect(levelUp(p, 'dao').ok).toBe(false);
    expect(levelUp({ ...p, shards: { ethi: 50 } }, 'ethi').ok).toBe(false); // 없는 캐릭터
    // 다 쓴 조각은 목록에서 빠진다
    const b = levelUp({ ...p, shards: { bazzi: 1 } }, 'bazzi');
    expect(b.ok && b.profile.shards).toEqual({});
  });

  it('repairs stored shards', () => {
    const p = repairProfile({ ...newProfile('a', 'x1', 0), shards: { dao: 7.9, bazzi: -3, nope: 5, uni: 0 } } as never);
    expect(p.shards).toEqual({ dao: 7 });
    const old = { ...newProfile('a', 'x1', 0) } as Partial<ReturnType<typeof newProfile>>;
    delete old.shards;
    expect(repairProfile(old as never).shards).toEqual({});
  });

  it('validates teams and names', () => {
    const p = newProfile('a', 'x1', 0);
    expect(setTeam(p, ['dao', 'dao', 'bazzi']).ok).toBe(false);
    expect(setTeam(p, ['dao', 'bazzi', 'ethi']).ok).toBe(false);
    const r = setTeam(p, ['dizni', 'dao', 'bazzi']);
    expect(r.ok && r.profile.team).toEqual(['dizni', 'dao', 'bazzi']);
    expect(validName('배찌짱')).toBe(true);
    expect(validName('a')).toBe(false);
    expect(validName('<script>')).toBe(false);
    expect(validName('열한글자이름입니다아')).toBe(true);
    expect(validName('열한글자이름입니다아아')).toBe(false);
  });

  it('pays coins by place plus wins and knockouts', () => {
    expect(matchCoins({ place: 1, wins: 1, kos: 1 })).toBe(PLACE_COINS[0] + 15);
    const r = applyMatch(newProfile('a', 'x1', 0), { place: 1, wins: 0, kos: 0 });
    expect(r.profile.stats).toEqual({ games: 1, firsts: 1, modes: {} });
    expect(r.profile.coins).toBe(STARTING_COINS + PLACE_COINS[0]);
  });

  it('repairs broken saved profiles', () => {
    const bad = { id: 'a', name: 'x1', coins: -5, chars: { dao: 99, ethi: 0, nope: 3 }, team: ['ethi', 'dao', 'dao'], stats: undefined, createdAt: 1 } as never;
    const p = repairProfile(bad);
    expect(p.coins).toBe(0);
    expect(p.chars).toEqual({ dao: 10, bazzi: 1, dizni: 1 });
    expect(p.team).toEqual(['dao', 'dizni', 'bazzi']);
  });
});
