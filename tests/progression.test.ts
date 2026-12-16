import { describe, expect, it } from 'vitest';
import { CHAR_IDS } from '../src/shared/data.ts';
import {
  DUPLICATE_REFUND, PLACE_COINS, SUMMON_COST, STARTING_COINS, applyMatch, levelCost, levelUp, matchCoins,
  newProfile, repairProfile, setTeam, summon, summonRates, teamOf, validName,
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

  it('summons follow the published rates and refund duplicates', () => {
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
    expect(owned.ok && owned.summoned).toEqual({ id: 'dao', duplicate: true });
    expect(owned.ok && owned.profile.coins).toBe(DUPLICATE_REFUND);
    expect(summon({ ...newProfile('a', 'x1', 0), coins: 10 }, 0.5).ok).toBe(false);
  });

  it('levels up with growing cost up to the cap', () => {
    let p = { ...newProfile('a', 'x1', 0), coins: 100000 };
    let spent = 0;
    for (let lv = 1; lv < 10; lv++) {
      const r = levelUp(p, 'dao');
      expect(r.ok).toBe(true);
      if (r.ok) { spent += levelCost(lv); p = r.profile; }
    }
    expect(p.chars.dao).toBe(10);
    expect(p.coins).toBe(100000 - spent);
    expect(levelUp(p, 'dao').ok).toBe(false);
    expect(levelUp(p, 'ethi').ok).toBe(false);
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
