import { describe, expect, it } from 'vitest';
import { BOND_IDS, BONDS, bondFx, bondFxText, bondLabel, bondsOf } from '../src/shared/bonds.ts';
import { CHAR_IDS, charStats, type CharId } from '../src/shared/data.ts';
import { GAUGE_MAX, battleBase, createGame, teamPower } from '../src/shared/rules.ts';
import { tutorialGame } from '../src/shared/tutorial.ts';
import { setups, team } from './helpers/sim.ts';

const hpOf = (ids: CharId[]) => ids.reduce((s, id) => s + charStats(id, 1).hp, 0);

describe('bonds (인연)', () => {
  it('has members that are real, different characters, and every character is in at least one bond', () => {
    for (const b of BOND_IDS) {
      const d = BONDS[b];
      expect(d.id).toBe(b);
      expect(new Set(d.members).size).toBe(d.members.length);
      expect(d.members.length).toBeGreaterThanOrEqual(2);
      expect(d.members.length).toBeLessThanOrEqual(3);
      for (const c of d.members) expect(CHAR_IDS).toContain(c);
      expect(bondFxText(d.fx)).not.toBe('');
    }
    for (const c of CHAR_IDS) expect(BOND_IDS.some((b) => BONDS[b].members.includes(c))).toBe(true);
  });

  it('finds the bonds of a team in any order and adds their effects', () => {
    expect(bondsOf(['dizni', 'dao', 'bazzi'])).toEqual(['pals', 'close']);
    expect(bondsOf(['bazzi', 'dizni', 'dao'])).toEqual(['pals', 'close']);
    expect(bondsOf([{ id: 'kephi' }, { id: 'uni' }, { id: 'sue' }])).toEqual(['care']);
    expect(bondsOf(['dao', 'marid', 'sue'])).toEqual(['water3']);
    expect(bondsOf(['dizni', 'kephi', 'lodumani'])).toEqual(['earth3']);
    expect(bondsOf(['dizni', 'marid', 'dao'])).toEqual(['close', 'trust']);
    expect(bondsOf(['sue', 'mos', 'lodumani'])).toEqual([]);
    expect(bondFx(['pals', 'close'])).toEqual({ hp: 5, power: 0, atk: 1, def: 1, gauge: 0 });
    expect(bondFx(['rival', 'care'])).toEqual({ hp: 0, power: 1, atk: 2, def: 2, gauge: 0 });
    expect(bondFx(undefined)).toEqual({ hp: 0, power: 0, atk: 0, def: 0, gauge: 0 });
    expect(bondFxText(BONDS.pals.fx)).toBe('전투 +1');
    expect(bondFxText(BONDS.rival.fx)).toBe('공격력 +1, 덤빌 때 +2');
    expect(bondFxText(BONDS.care.fx)).toBe('막을 때 +2');
    expect(bondFxText(BONDS.earth3.fx)).toBe('체력 +4, 막을 때 +1');
    expect(bondFxText(BONDS.tinker.fx)).toBe('처음 기술 게이지 +25%');
    expect(bondLabel('pals')).toBe('단짝(다오·배찌)');
  });

  it('applies to the game: team hp, power, battle values and starting gauge', () => {
    const s = createGame(setups([
      team(['dizni', 'dao', 'bazzi']), // 가까운 친구(체력 +5), 단짝(전투 +1)
      team(['marid', 'dizni', 'kephi']), // 믿고 맡기는 사이(공격력 +2)
      team(['ethi', 'mos', 'sue']), // 기술자 동료(게이지 +25)
      team(['sue', 'mos', 'lodumani']), // 없음
    ]), 3);
    const [a, b, c, d] = s.players;
    expect(a.bonds).toEqual(['pals', 'close']);
    expect(a.maxHp).toBe(hpOf(['dizni', 'dao', 'bazzi']) + 5);
    expect(a.hp).toBe(a.maxHp);
    expect(battleBase(s, 0, 'atk').add).toBe(charStats('bazzi', 1).wit + 1);
    expect(battleBase(s, 0, 'def').add).toBe(charStats('bazzi', 1).wit + 1);
    expect(b.bonds).toEqual(['trust']);
    expect(teamPower(b)).toBe(charStats('marid', 1).power + 2);
    expect(teamPower(a)).toBe(charStats('dizni', 1).power);
    expect(c.bonds).toEqual(['tinker']);
    expect(c.gauge).toBe(25);
    expect(c.gauge).toBeLessThanOrEqual(GAUGE_MAX);
    expect(d.bonds).toEqual([]);
    expect(d.maxHp).toBe(hpOf(['sue', 'mos', 'lodumani']));
    expect(d.gauge).toBe(0);
  });

  it('only the attacking or defending side counts for rival and care', () => {
    const s = createGame(setups([team(['dao', 'kephi', 'uni']), team(['kephi', 'uni', 'dao'])]), 5);
    expect(s.players[0].bonds).toEqual(['rival', 'care']);
    const wit = (id: CharId) => charStats(id, 1).wit;
    expect(battleBase(s, 0, 'atk').add).toBe(wit('uni') + 2);
    expect(battleBase(s, 0, 'def').add).toBe(wit('uni') + 2);
    expect(teamPower(s.players[0])).toBe(charStats('dao', 1).power + 1);
    // 덤빌 때는 승부 상대만, 막을 때는 챙겨 주는 사이만
    const solo = createGame(setups([team(['dao', 'mos', 'uni']), team(['kephi', 'uni', 'sue'])]), 5);
    expect(battleBase(solo, 0, 'atk').add).toBe(wit('uni') + 2);
    expect(battleBase(solo, 0, 'def').add).toBe(wit('uni'));
    expect(battleBase(solo, 1, 'atk').add).toBe(wit('sue'));
    expect(battleBase(solo, 1, 'def').add).toBe(wit('sue') + 2);
  });

  it('can be turned off (tutorial keeps its scripted numbers)', () => {
    const off = createGame(setups([team(['dizni', 'dao', 'bazzi']), team(['kephi', 'marid', 'uni'])]), 1, 'village', 'solo', { bonds: false });
    expect(off.players[0].bonds).toEqual([]);
    expect(off.players[0].maxHp).toBe(hpOf(['dizni', 'dao', 'bazzi']));
    const t = tutorialGame('나');
    expect(t.players.every((p) => p.bonds.length === 0)).toBe(true);
  });
});
