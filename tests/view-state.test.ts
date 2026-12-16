import { describe, expect, it } from 'vitest';
import { applyEvent } from '../src/game/view-state.ts';
import { botAction } from '../src/shared/ai.ts';
import { CHAR_IDS, type CharId } from '../src/shared/data.ts';
import { act, createGame, eventFor, viewFor, waitingSeats } from '../src/shared/rules.ts';
import { setups, team } from './helpers/sim.ts';

describe('client view replay', () => {
  it('replaying events on the old view gives the new view (position, hp, cards, gauge, status)', () => {
    let checked = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const ids = [...CHAR_IDS];
      const teams = [0, 1, 2, 3].map((i) => team([0, 1, 2].map((k) => ids[(seed * 3 + i * 3 + k) % ids.length]) as CharId[], 1 + (seed % 5)));
      const s = createGame(setups(teams), seed * 7919);
      const viewer = seed % 4;
      while (s.phase !== 'ended') {
        const before = viewFor(s, viewer);
        const seat = waitingSeats(s)[0];
        const r = act(s, seat, botAction(s, seat));
        if (!r.ok) throw new Error(r.error);
        // JSON 왕복: 서버가 보낸 그대로(undefined → null)
        const events = JSON.parse(JSON.stringify(r.events.map((e) => eventFor(e, viewer))));
        for (const e of events) applyEvent(before, e);
        const after = viewFor(s, viewer);
        expect(before.turn).toBe(after.turn);
        expect(before.phase).toBe(after.phase);
        expect(before.round).toBe(after.round);
        expect(before.weather).toBe(after.weather);
        expect(before.traps).toEqual(after.traps);
        before.players.forEach((p, i) => {
          const q = after.players[i];
          const pick = (x: typeof p) => [x.tile, x.hp, x.skip, x.jail, x.gauge, x.out, x.finished, x.hand.length, x.pile, x.luck, s.phase === 'ended' ? 0 : x.peace];
          expect(pick(p)).toEqual(pick(q));
          if (i === viewer) expect([...p.hand].sort()).toEqual([...q.hand].sort());
        });
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });
});
