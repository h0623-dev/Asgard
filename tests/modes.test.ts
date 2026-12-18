import { describe, expect, it } from 'vitest';
import { BOARDS, BOARD_IDS, CHAR_IDS, MODES, MODE_IDS, sideOf, type ItemId, type ModeId, type TileType } from '../src/shared/data.ts';
import { matchCoins, TEAM_COINS } from '../src/shared/progression.ts';
import {
  act, createGame, FIRST_DIE, GAUGE_PER_STEP, GAUGE_TILE, leaderFoe, SECOND_HEAD, waitingSeats, resultPlace, standings, type GameEvent, type GameState,
} from '../src/shared/rules.ts';
import { randomInt } from '../src/shared/rng.ts';
import { botAction } from '../src/shared/ai.ts';
import { FIRST_ROLL_MS, startDelayMs } from '../src/shared/protocol.ts';
import { playBotGame, setups, team } from './helpers/sim.ts';

const find = <K extends GameEvent['e']>(ev: GameEvent[], e: K) => ev.find((x) => x.e === e) as Extract<GameEvent, { e: K }> | undefined;
const ok = (r: ReturnType<typeof act>) => { if (!r.ok) throw new Error(r.error); return r.events; };
const teams = (n: number) => Array.from({ length: n }, (_, i) => team([0, 1, 2].map((k) => CHAR_IDS[(i * 3 + k) % CHAR_IDS.length])));
const game = (mode: ModeId, board = MODES[mode].ring ? 'stadium' : 'village') => {
  const s = createGame(setups(teams(MODES[mode].seats)), 5, board, mode);
  for (const p of s.players) p.hand = [];
  // 규칙 시험은 자리 0(빨강)부터 굴린다(선공 주사위는 따로 시험)
  s.first = s.turn = 0;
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
    // 6명: 굴리는 순서(선공 자리부터)만큼 앞에서 출발하고, 나중에 굴리는 편은 SECOND_HEAD 칸 더(모든 판 같음)
    const H = SECOND_HEAD;
    for (const id of ['village', 'forest', 'pirate', 'factory', 'desert', 'ice']) {
      for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
        const s = createGame(setups(teams(6)), seed, id, 'trio');
        const red = s.firstRoll!.side === 0;
        expect(s.first).toBe(s.firstRoll!.side);
        expect(s.turn).toBe(s.first);
        expect(s.players.map((p) => p.trail.length - 1)).toEqual(red ? [0, 1 + H, 2, 3 + H, 4, 5 + H] : [5 + H, 0, 1 + H, 2, 3 + H, 4]);
      }
    }
  });

  it('rolls the colored first die: the side of the face goes first, turns alternate and rounds start from it', () => {
    const seen = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) {
      const s = createGame(setups(teams(4)), seed, 'village', 'duo');
      const { face, side } = s.firstRoll!;
      expect(face).toBeGreaterThanOrEqual(1);
      expect(face).toBeLessThanOrEqual(6);
      expect(side).toBe(FIRST_DIE[face - 1]);
      expect(s.players[s.first!].side).toBe(side);
      seen.add(side);
    }
    expect([...seen].sort()).toEqual([0, 1]);
    // 개인전·1:1 대결은 주사위 없이 자리 0부터
    expect(createGame(setups(teams(4)), 3, 'village', 'solo')).toMatchObject({ first: 0, turn: 0 });
    expect(createGame(setups(teams(4)), 3, 'village', 'solo').firstRoll).toBeUndefined();
    // 서버·연습판은 선공 주사위 연출만큼 기다린 뒤 첫 행동을 받는다(팀전만)
    expect(startDelayMs(createGame(setups(teams(4)), 3, 'village', 'duo'))).toBe(FIRST_ROLL_MS);
    expect(startDelayMs(createGame(setups(teams(4)), 3, 'village', 'solo'))).toBe(0);

    // 파랑 선공: 차례는 1 → 2 → 3 → 0, 라운드는 자리 1 차례가 다시 올 때 바뀐다
    let seed = 1;
    while (createGame(setups(teams(4)), seed, 'village', 'duo').firstRoll!.side !== 1) seed++;
    const s = createGame(setups(teams(4)), seed, 'village', 'duo');
    const turns: [number, number][] = [];
    for (let k = 0; k < 400 && s.phase !== 'ended' && turns.length < 9; k++) {
      const seat = waitingSeats(s)[0];
      const r = act(s, seat, botAction(s, seat));
      if (!r.ok) throw new Error(r.error);
      for (const e of r.events) if (e.e === 'turn') turns.push([e.seat, e.round]);
    }
    const order = turns.map(([seat]) => seat);
    for (let i = 1; i < order.length; i++) {
      if (s.players[order[i - 1]].skip === 0) expect(order[i]).not.toBe(order[i - 1]);
    }
    for (const [seat, round] of turns) if (seat === 1) expect(round).toBeGreaterThan(1);
    expect(turns.find(([seat]) => seat === 0)?.[1]).toBe(1);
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

  it('sends an ally it passes half the steps left (rounded down) and still goes all of its own', () => {
    // 10칸에서 3: 11칸(우리 편)에 닿을 때 남은 2칸 → 우리 편 1칸(12칸 게이지 발판), 나는 2칸 그대로(13칸)
    const s = game('duo');
    clearOthers(s, [0, 2]);
    place(s, 0, T(10).id);
    place(s, 2, T(11).id);
    const gauge = s.players[2].gauge;
    rigMove(s, 3);
    const ev = ok(act(s, 0, { t: 'roll' }));
    expect(find(ev, 'help')).toEqual({ e: 'help', seat: 0, ally: 2, left: 2, steps: 1 });
    expect(s.players[2].tile).toBe(12);
    expect(s.players[0].tile).toBe(13);
    // 밀린 편도 칸마다 게이지가 차고, 멈춘 칸(게이지 발판) 효과를 받는다
    expect(find(ev, 'tile')).toMatchObject({ seat: 2, kind: 'gauge' });
    expect(s.players[2].gauge).toBe(Math.min(100, gauge + GAUGE_PER_STEP + GAUGE_TILE));
    // 연출 순서: 내가 11칸까지 → 밀어주기 → 우리 편 이동·발판 → 내가 나머지 → 다음 차례
    expect(ev.filter((e) => ['move', 'help', 'tile', 'turn'].includes(e.e)).map((e) => `${e.e}${'seat' in e ? e.seat : ''}`))
      .toEqual(['move0', 'help0', 'move2', 'tile2', 'move0', 'turn1']);

    // 남은 3칸 → 우리 편 1칸, 나는 3칸 / 남은 1칸 → 밀지 않음
    for (const [roll, ally, me] of [[4, 12, 14], [2, 11, 12]]) {
      const o = game('duo');
      clearOthers(o, [0, 2]);
      place(o, 0, T(10).id);
      place(o, 2, T(11).id);
      rigMove(o, roll);
      const e2 = ok(act(o, 0, { t: 'roll' }));
      expect(find(e2, 'help')?.steps).toBe(roll > 2 ? Math.floor((roll - 1) / 2) : undefined);
      expect([o.players[2].tile, o.players[0].tile]).toEqual([ally, me]);
    }
  });

  it('sends every ally on the tile, but a pushed ally pushes no one (3:3)', () => {
    // 같은 칸의 우리 편 둘: 둘 다 남은 4칸의 반(2칸)씩, 나는 4칸
    const s = game('trio');
    clearOthers(s, [0, 2, 4]);
    place(s, 0, T(10).id);
    place(s, 2, T(11).id);
    place(s, 4, T(11).id);
    rigMove(s, 5);
    const ev = ok(act(s, 0, { t: 'roll' }));
    expect(ev.filter((e) => e.e === 'help')).toMatchObject([{ seat: 0, ally: 2, left: 4, steps: 2 }, { seat: 0, ally: 4, left: 4, steps: 2 }]);
    expect([s.players[2].tile, s.players[4].tile]).toEqual([13, 13]);

    // 밀린 편은 다른 우리 편을 밀지 않는다(미는 것은 주사위를 던진 사람만): 자리 2가 3칸 가며 12칸의 자리 4를 지나쳐도 그대로
    const c = game('trio');
    clearOthers(c, [0, 2, 4]);
    place(c, 0, T(10).id);
    place(c, 2, T(11).id);
    place(c, 4, T(12).id);
    c.turnSteps = 4;
    rigMove(c, 3);
    const ev2 = ok(act(c, 0, { t: 'roll' }));
    // 던진 사람(자리 0)은 12칸에서 자리 4를 밀어 준다: 남은 5칸의 반
    expect(ev2.filter((e) => e.e === 'help')).toMatchObject([{ seat: 0, ally: 2, left: 6, steps: 3 }, { seat: 0, ally: 4, left: 5, steps: 2 }]);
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

  it('lets a pushed ally pick a fork at random', () => {
    // 23칸(우리 편) 다음 24칸이 갈림길(25 · 69)
    const ends = new Set<number>();
    for (const k of [0, 1]) {
      const s = game('duo');
      clearOthers(s, [0, 2]);
      place(s, 0, T(22).id);
      place(s, 2, T(23).id);
      rig(s, (r) => 1 + randomInt(r, 6) === 5 && randomInt(r, 2) === k);
      const ev = ok(act(s, 0, { t: 'roll' }));
      const moved = ev.find((e) => e.e === 'move' && e.seat === 2) as Extract<GameEvent, { e: 'move' }>;
      expect(moved.path).toEqual([24, T(24).next[k]]);
      // 우리 편이 끝난 뒤(멈춘 칸 효과까지) 나는 갈림길에서 직접 고른다
      expect(s.phase).toBe('branch');
      ends.add(moved.path[1]);
    }
    expect([...ends].sort((x, y) => x - y)).toEqual([...T(24).next].sort((x, y) => x - y));
  });

  it('plays a pushed ally by the roller rules: traps, forced fights and the goal', () => {
    // 지나가는 12칸 함정: 밀린 우리 편이 걸려 거기 멈춘다. 함정이 터졌으니 나는 그대로 간다
    const s = game('duo');
    clearOthers(s, [0, 2]);
    s.traps.push({ tile: 12, owner: 1, turns: 1 });
    place(s, 0, T(10).id);
    place(s, 2, T(11).id);
    rigMove(s, 5);
    const ev = ok(act(s, 0, { t: 'roll' }));
    expect(ev.filter((e) => e.e === 'trap')).toMatchObject([{ seat: 2, tile: 12 }]);
    expect(s.players[2]).toMatchObject({ tile: 12, skip: 1 });
    expect(ev.filter((e) => e.e === 'move' && e.seat === 0).flatMap((e) => (e as { path: number[] }).path)).toEqual([11, 12, 13, 14, 15]);

    // 지나치는 상대와는 고르지 않고 무조건 전투
    const f = game('duo');
    clearOthers(f, [0, 1, 2]);
    place(f, 0, T(10).id);
    place(f, 2, T(11).id);
    place(f, 1, T(12).id);
    rigMove(f, 5);
    const ev2 = ok(act(f, 0, { t: 'roll' }));
    expect(find(ev2, 'meet')?.seat).not.toBe(2);
    expect(find(ev2, 'clash')).toMatchObject({ a: 2, b: 1, forced: false, pushed: true });
    expect(find(ev2, 'battle')).toBeDefined();

    // 골까지 2칸 앞의 우리 편을 밀면 골인: 우리 편 승리
    const g = game('duo');
    clearOthers(g, [0, 2]);
    const goal = board.goal;
    const p1 = before(goal), p2 = before(p1);
    place(g, 0, before(p2));
    place(g, 2, p2);
    rigMove(g, 5);
    const ev3 = ok(act(g, 0, { t: 'roll' }));
    expect(ev3.find((e) => e.e === 'move' && e.seat === 2)).toMatchObject({ path: [p1, goal] });
    expect(find(ev3, 'finish')).toMatchObject({ seat: 2 });
    expect(g.phase).toBe('ended');
    expect(g.players[0].tile).toBe(p2);
    expect([resultPlace(g, 0), resultPlace(g, 2), resultPlace(g, 1)]).toEqual([1, 1, 2]);
  });

  it('skips a trapped or jailed ally', () => {
    for (const stuck of ['skip', 'jail'] as const) {
      const j = game('duo');
      clearOthers(j, [0, 2]);
      place(j, 0, T(10).id);
      place(j, 2, T(11).id);
      j.players[2][stuck] = 1;
      rigMove(j, 5);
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
