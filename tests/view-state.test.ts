import { describe, expect, it } from 'vitest';
import { applyEvent } from '../src/game/view-state.ts';
import { botAction } from '../src/shared/ai.ts';
import { CHAR_IDS, type CharId } from '../src/shared/data.ts';
import { act, createGame, eventFor, viewFor } from '../src/shared/rules.ts';
import { setups, team } from './helpers/sim.ts';

describe('client view replay', () => {
  it('replaying events on the old view gives the new view (position, hp, cards, status)', () => {
    let checked = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const ids = [...CHAR_IDS];
      const teams = [0, 1, 2, 3].map((i) => team([0, 1, 2].map((k) => ids[(seed * 3 + i * 3 + k) % ids.length]) as CharId[], 1 + (seed % 5)));
      const s = createGame(setups(teams), seed * 7919);
      const viewer = seed % 4;
      while (s.phase !== 'ended') {
        const before = viewFor(s, viewer);
        const r = act(s, s.turn, botAction(s, s.turn));
        if (!r.ok) throw new Error(r.error);
        // JSON 왕복: 서버가 보낸 그대로(undefined → null)
        const events = JSON.parse(JSON.stringify(r.events.map((e) => eventFor(e, viewer))));
        for (const e of events) applyEvent(before, e);
        const after = viewFor(s, viewer);
        expect(before.turn).toBe(after.turn);
        expect(before.phase).toBe(after.phase);
        expect(before.round).toBe(after.round);
        before.players.forEach((p, i) => {
          const q = after.players[i];
          expect([p.tile, p.hp, p.skip, p.finished, p.hand.length]).toEqual([q.tile, q.hp, q.skip, q.finished, q.hand.length]);
          if (i === viewer) expect([...p.hand].sort()).toEqual([...q.hand].sort());
        });
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });
});
