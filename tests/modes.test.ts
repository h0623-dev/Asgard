import { describe, expect, it } from 'vitest';
import { BOARDS, BOARD_IDS, CHAR_IDS, MODES, MODE_IDS, sideOf, type ItemId, type ModeId, type TileType } from '../src/shared/data.ts';
import { matchCoins, TEAM_COINS } from '../src/shared/progression.ts';
import {
  act, createGame, leaderFoe, resultPlace, standings, type GameEvent, type GameState,
} from '../src/shared/rules.ts';
import { randomInt } from '../src/shared/rng.ts';
import { playBotGame, setups, team } from './helpers/sim.ts';

const find = <K extends GameEvent['e']>(ev: GameEvent[], e: K) => ev.find((x) => x.e === e) as Extract<GameEvent, { e: K }> | undefined;
const ok = (r: ReturnType<typeof act>) => { if (!r.ok) throw new Error(r.error); return r.events; };
const teams = (n: number) => Array.from({ length: n }, (_, i) => team([0, 1, 2].map((k) => CHAR_IDS[(i * 3 + k) % CHAR_IDS.length])));
const game = (mode: ModeId, board = MODES[mode].ring ? 'stadium' : 'village') => {
  const s = createGame(setups(teams(MODES[mode].seats)), 5, board, mode);
  for (const p of s.players) p.hand = [];
  return s;
};
const board = BOARDS.village;
const T = (id: number) => board.tiles[id];
const before = (tile: number) => board.tiles.find((t) => t.next.includes(tile))!.id;
function place(s: GameState, seat: number, tile: number) {
  const p = s.players[seat];
  p.tile = tile;
  p.trail = [...BOARDS[s.board].route[tile]];
}
function rig(s: GameState, want: (probe: { rng: number }) => boolean) {
  for (let seed = 1; seed < 200000; seed++) if (want({ rng: seed })) { s.rng = seed; return; }
  throw new Error('no seed');
}
const rigMove = (s: GameState, n: number) => rig(s, (r) => 1 + randomInt(r, 6) === n);
/** seat 이외의 사람은 모두 출발점에 둔다(지나가는 길에 아무도 없게) */
const clearOthers = (s: GameState, keep: number[]) => s.players.forEach((p) => { if (!keep.includes(p.seat)) place(s, p.seat, BOARDS[s.board].start); });

describe('every board', () => {
  for (const id of BOARD_IDS.filter((x) => !BOARDS[x].ring)) {
    const b = BOARDS[id];
    it(`${id}: tiles link to grid neighbours, never overlap, and every tile reaches the goal`, () => {
      expect(b.id).toBe(id);
      expect(b.name.length).toBeGreaterThan(1);
      expect(b.tiles[b.start].type).toBe('start');
      expect(b.tiles[b.goal].type).toBe('goal');
      const seen = new Set<string>();
      for (const t of b.tiles) {
        expect(t.x >= 0 && t.x < b.cols && t.y >= 0 && t.y < b.rows).toBe(true);
        const k = `${t.x},${t.y}`;
        expect(seen.has(k)).toBe(false);
        seen.add(k);
        expect(Number.isFinite(b.dist[t.id])).toBe(true);
        for (const n of t.next) {
          const u = b.tiles[n];
          expect(Math.abs(u.x - t.x) + Math.abs(u.y - t.y)).toBe(1);
        }
        const r = b.route[t.id];
        expect(r[0]).toBe(b.start);
        expect(r[r.length - 1]).toBe(t.id);
      }
      // 6명이 자리 번호만큼 앞에서 출발해도 갈림길 전이다
      for (let i = 0; i < 5; i++) expect(b.tiles[i].next).toHaveLength(1);
    });
    it(`${id}: has a sensible length, paired warps and most tile kinds`, () => {
      expect(b.dist[b.start]).toBeGreaterThanOrEqual(58);
      expect(b.dist[b.start]).toBeLessThanOrEqual(72);
      const warps = b.tiles.filter((t) => t.type === 'warp');
      for (const w of warps) {
        const o = b.tiles[w.pair!];
        expect(o.label).toBe(w.label);
        expect(o.pair).toBe(w.id);
        // 비밀 통로는 너무 멀리 건너뛰지 않는다
        expect(Math.abs(b.dist[w.id] - b.dist[o.id])).toBeLessThanOrEqual(14);
      }
      const kinds: TileType[] = ['item', 'bless', 'curse', 'boost', 'jail', 'warp', 'fate', 'gauge', 'lucky', 'unlucky', 'weather', 'arena', 'joker'];
      for (const k of kinds) expect(b.tiles.some((t) => t.type === k), k).toBe(true);
      for (const t of b.tiles) {
        if (t.type === 'weather') expect(t.el).toBeTruthy();
        if (t.type === 'boost') expect(t.n).toBeGreaterThan(0);
      }
    });
  }
});

describe('team modes', () => {
  it('needs exactly 4 (2:2) or 6 (3:3) players and alternates sides by seat', () => {
    expect(() => createGame(setups(teams(3)), 1, 'village', 'duo')).toThrow();
    expect(() => createGame(setups(teams(4)), 1, 'village', 'trio')).toThrow();
    for (const mode of MODE_IDS) {
      const s = game(mode);
      expect(s.mode).toBe(mode);
      expect(s.players).toHaveLength(MODES[mode].seats);
      s.players.forEach((p) => expect(p.side).toBe(sideOf(mode, p.seat)));
    }
    expect(game('trio').players.map((p) => p.side)).toEqual([0, 1, 0, 1, 0, 1]);
    // 6명: 자리 번호만큼 앞에서 출발하고, 나중에 굴리는 파랑 편(홀수 자리)은 판마다 정한 칸만큼 더(지금은 모든 판 1칸)
    for (const id of ['village', 'pirate', 'factory', 'desert']) {
      expect(game('trio', id).players.map((p) => p.trail.length - 1)).toEqual([0, 2, 2, 4, 4, 6]);
    }
  });

  it('never fights an ally: passing or landing on an ally just goes on', () => {
    const s = game('duo');
    clearOthers(s, [0, 2]);
    place(s, 0, T(10).id);
    place(s, 2, T(12).id); // 같은 편(자리 0과 2)
    rigMove(s, 2);
    const ev = ok(act(s, 0, { t: 'roll' }));
    expect(find(ev, 'clash')).toBeUndefined();
    expect(s.players[0].tile).toBe(T(12).id);

    const s2 = game('duo');
    clearOthers(s2, [0, 2]);
    place(s2, 0, T(10).id);
    place(s2, 2, T(11).id);
    rigMove(s2, 3);
    const ev2 = ok(act(s2, 0, { t: 'roll' }));
    expect(find(ev2, 'meet')).toBeUndefined();
    expect(s2.players[0].tile).toBe(T(13).id);
  });

  it('still challenges a foe of the other side', () => {
    const s = game('duo');
    clearOthers(s, [0, 1]);
    place(s, 0, T(10).id);
    place(s, 1, T(11).id);
    rigMove(s, 3);
    const ev = ok(act(s, 0, { t: 'roll' }));
    expect(find(ev, 'meet')).toMatchObject({ foe: 1 });
  });

  it("does not spring an ally's water balloon trap", () => {
    const s = game('duo');
    clearOthers(s, [0, 2]);
    s.traps.push({ tile: T(12).id, owner: 2, turns: 1 });
    place(s, 0, T(10).id);
    rigMove(s, 4);
    const ev = ok(act(s, 0, { t: 'roll' }));
    expect(find(ev, 'trap')).toBeUndefined();
    expect(s.players[0].tile).toBe(T(14).id);
  });

  it('pushes an ally it passes up to 3 tiles ahead, once per move', () => {
    const s = game('duo');
    clearOthers(s, [0, 2]);
    place(s, 0, T(10).id);
    place(s, 2, T(11).id);
    rigMove(s, 3);
    const ev = ok(act(s, 0, { t: 'roll' }));
    expect(find(ev, 'help')).toEqual({ e: 'help', seat: 0, ally: 2, path: [12, 13, 14] });
    expect(s.players[2].tile).toBe(14);
    expect(s.players[2].trail.slice(-4)).toEqual([11, 12, 13, 14]);
    // 밀려 간 칸(감옥)의 효과는 없다
    expect(s.players[2].jail).toBe(0);
    // 이동 연출: 내가 11칸까지 간 뒤 밀어 주고 나머지를 간다
    expect(ev.filter((e) => e.e === 'move' || e.e === 'help').map((e) => e.e)).toEqual(['move', 'help', 'move']);

    // 5칸: 11칸에서 밀어 준 우리 편을 14칸에서 다시 지나쳐도 한 번만
    const s2 = game('duo');
    clearOthers(s2, [0, 2]);
    place(s2, 0, T(10).id);
    place(s2, 2, T(11).id);
    rigMove(s2, 5);
    const ev2 = ok(act(s2, 0, { t: 'roll' }));
    expect(ev2.filter((e) => e.e === 'help')).toHaveLength(1);
    expect(s2.players[2].tile).toBe(14);
  });

  it('does not push an ally it lands on, or in solo games', () => {
    const s = game('duo');
    clearOthers(s, [0, 2]);
    place(s, 0, T(10).id);
    place(s, 2, T(12).id);
    rigMove(s, 2);
    expect(find(ok(act(s, 0, { t: 'roll' })), 'help')).toBeUndefined();
    expect(s.players[2].tile).toBe(12);

    const solo = game('solo');
    clearOthers(solo, [0, 2]);
    place(solo, 0, T(10).id);
    place(solo, 2, T(11).id);
    rigMove(solo, 3);
    const ev = ok(act(solo, 0, { t: 'roll' }));
    expect(find(ev, 'help')).toBeUndefined();
    expect(find(ev, 'meet')).toMatchObject({ foe: 2 });
  });

  it('stops the push before a foe trap or the goal, and skips a trapped or jailed ally', () => {
    const s = game('duo');
    clearOthers(s, [0, 2]);
    s.traps.push({ tile: 13, owner: 1, turns: 1 });
    place(s, 0, T(10).id);
    place(s, 2, T(11).id);
    rigMove(s, 2);
    expect(find(ok(act(s, 0, { t: 'roll' })), 'help')).toMatchObject({ path: [12] });
    expect(s.players[2].tile).toBe(12);

    const g = game('duo');
    clearOthers(g, [0, 2]);
    const goal = board.goal;
    const p1 = before(goal), p2 = before(p1);
    place(g, 0, before(p2));
    place(g, 2, p2);
    rigMove(g, 2);
    expect(find(ok(act(g, 0, { t: 'roll' })), 'help')).toMatchObject({ path: [p1] });
    expect(g.players[2].finished).toBe(false);

    for (const stuck of ['skip', 'jail'] as const) {
      const j = game('duo');
      clearOthers(j, [0, 2]);
      place(j, 0, T(10).id);
      place(j, 2, T(11).id);
      j.players[2][stuck] = 1;
      rigMove(j, 3);
      expect(find(ok(act(j, 0, { t: 'roll' })), 'help')).toBeUndefined();
      expect(j.players[2].tile).toBe(11);
    }
  });

  it('aims banana and turtle at the leading foe, never an ally', () => {
    const s = game('duo');
    place(s, 2, T(40).id); // 같은 편이 가장 앞
    place(s, 1, T(30).id);
    place(s, 3, T(20).id);
    expect(leaderFoe(s, 0)).toBe(1);
    s.players[0].hand = ['banana' as ItemId];
    const ev = ok(act(s, 0, { t: 'item', slot: 0 }));
    expect(find(ev, 'item')!.target).toBe(1);
  });

  it('one member at the goal wins for the whole side; ranking groups the sides', () => {
    const s = game('trio');
    s.turn = 3;
    place(s, 3, before(board.goal));
    place(s, 0, T(50).id);
    rigMove(s, 6);
    const ev = ok(act(s, 3, { t: 'roll' }));
    const end = find(ev, 'end')!;
    expect(end).toMatchObject({ reason: 'goal', winner: 3, side: 1 });
    expect(s.ranking!.slice(0, 3).every((seat) => s.players[seat].side === 1)).toBe(true);
    expect(s.ranking![0]).toBe(3);
    for (const p of s.players) expect(resultPlace(s, p.seat)).toBe(p.side === 1 ? 1 : 2);
  });

  it('two knockouts do not end a team game; knocking out the whole other side does', () => {
    const s = game('duo');
    s.players[0].stats.kos = 1;
    s.players[1].out = true;
    s.outs.push(1);
    s.players[3].hp = 1;
    clearOthers(s, [0, 3]);
    place(s, 3, T(13).id);
    place(s, 0, before(T(13).id));
    rig(s, (r) => {
      const t = structuredClone(s);
      t.rng = r.rng;
      const res = act(t, 0, { t: 'roll' });
      return res.ok && find(res.events, 'battle')?.winner === 'a' && find(res.events, 'roll')!.total === 1;
    });
    const ev = ok(act(s, 0, { t: 'roll' }));
    expect(find(ev, 'out')).toMatchObject({ seat: 3, by: 0 });
    expect(find(ev, 'end')).toMatchObject({ reason: 'ko', side: 0 });
    expect(standings(s).slice(0, 2).sort()).toEqual([0, 2]);

    // 2:2 에서 상대 한 명만 탈락시키면(내가 2명째 KO 여도) 판은 계속된다
    const s2 = game('duo');
    s2.players[0].stats.kos = 1;
    s2.players[3].hp = 1;
    clearOthers(s2, [0, 3]);
    place(s2, 3, T(13).id);
    place(s2, 0, before(T(13).id));
    rig(s2, (r) => {
      const t = structuredClone(s2);
      t.rng = r.rng;
      const res = act(t, 0, { t: 'roll' });
      return res.ok && find(res.events, 'battle')?.winner === 'a' && find(res.events, 'roll')!.total === 1;
    });
    const ev2 = ok(act(s2, 0, { t: 'roll' }));
    expect(find(ev2, 'out')).toBeTruthy();
    expect(find(ev2, 'end')).toBeUndefined();
    expect(s2.phase).not.toBe('ended');
  });

  it('pays the same coins to everyone on a side', () => {
    expect(matchCoins({ place: 1, wins: 0, kos: 0, team: true })).toBe(TEAM_COINS.win);
    expect(matchCoins({ place: 2, wins: 0, kos: 0, team: true })).toBe(TEAM_COINS.lose);
  });

  it('bot games end on every board in every mode', () => {
    for (const id of BOARD_IDS) {
      for (const mode of MODE_IDS.filter((m) => MODES[m].ring === !!BOARDS[id].ring)) {
        for (let seed = 1; seed <= 4; seed++) {
          const { state, events } = playBotGame(seed * 97, teams(MODES[mode].seats), id, mode);
          const end = find(events, 'end')!;
          expect(state.ranking).toHaveLength(MODES[mode].seats);
          expect(end.side).toBe(state.players[state.ranking![0]].side);
          expect(state.round).toBeLessThanOrEqual(31);
        }
      }
    }
  });
});
