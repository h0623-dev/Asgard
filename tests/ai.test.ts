import { describe, expect, it } from 'vitest';
import type { CharId } from '../src/shared/data.ts';
import { createGame, type GameState } from '../src/shared/rules.ts';
import { HOPELESS, battleOdds, botAction } from '../src/shared/ai.ts';
import { setups, team } from './helpers/sim.ts';

/** 0번(덤빈 팀)이 1번(막는 팀, 레벨 30)에게 덤빈 전투 준비. 0번 손에 hand */
function prep(a: CharId[], b: CharId[], hand: GameState['players'][number]['hand']): GameState {
  const s = createGame(setups([team(a), team(b, 30)]), 3, 'village', 'solo');
  s.weather = null;
  s.phase = 'battle';
  s.battle = { id: 1, a: 0, b: 1, tile: 5, resume: 'land', steps: 0, forced: false, ready: [false, false], picks: [null, null] } as GameState['battle'];
  for (const p of s.players) { p.gauge = 0; p.hand = []; }
  s.players[0].hand = hand;
  return s;
}

describe('bot battle cards', () => {
  it('keeps its cards when even the card cannot turn the fight', () => {
    // 주사위 1개 + 작전 1 VS 주사위 3개 + 작전 4 이상: 슈퍼스타를 써도 가망이 없다
    const s = prep(['kephi', 'bazzi', 'dizni'], ['marid', 'dao', 'uni'], ['star', 'potion']);
    expect(battleOdds(s, 0, 1)).toBeLessThan(0.02);
    expect(botAction(s, 0)).toEqual({ t: 'battle', pick: { k: 'none' } });
  });

  it('still plays a card that can turn a losing fight', () => {
    const s = prep(['bazzi', 'dao', 'dizni'], ['mos', 'sue', 'uni'], ['star']);
    const odds = battleOdds(s, 0, 1);
    expect(odds).toBeLessThan(HOPELESS);
    expect(odds).toBeGreaterThan(0.05);
    expect(botAction(s, 0)).toEqual({ t: 'battle', pick: { k: 'card', slot: 0 } });
  });

  it('plays a card in a close fight as before', () => {
    const s = prep(['dao', 'bazzi', 'uni'], ['marid', 'kephi', 'lodumani'], ['potion']);
    const odds = battleOdds(s, 0, 1);
    expect(odds).toBeGreaterThan(HOPELESS);
    expect(odds).toBeLessThan(0.75);
    expect(botAction(s, 0)).toEqual({ t: 'battle', pick: { k: 'card', slot: 0 } });
  });
});
