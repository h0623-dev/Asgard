import { describe, expect, it } from 'vitest';
import { BOARDS, BOARD_IDS, CHAR_IDS, ELEMENTS, MODES, boardFor, boardsFor, type ModeId } from '../src/shared/data.ts';
import { matchCoins, TEAM_COINS } from '../src/shared/progression.ts';
import {
  DUEL_ROUNDS, FLAG_HEAL, TRAIL_KEEP, act, createGame, flagCount, isTeamMode, isVersus, moveDir, nextOf, resultPlace, roundsOf, startOf, viewFor,
  type GameEvent, type GameState,
} from '../src/shared/rules.ts';
import { randomInt } from '../src/shared/rng.ts';
import { botAction } from '../src/shared/ai.ts';
import { playBotGame, setups, team } from './helpers/sim.ts';

const board = BOARDS.stadium;
const N = board.tiles.length;
const find = <K extends GameEvent['e']>(ev: GameEvent[], e: K) => ev.find((x) => x.e === e) as Extract<GameEvent, { e: K }> | undefined;
const ok = (r: ReturnType<typeof act>) => { if (!r.ok) throw new Error(r.error); return r.events; };
const teams = () => [team(['dizni', 'dao', 'bazzi']), team(['kephi', 'marid', 'uni'])];
const duel = (seed = 3): GameState => {
  const s = createGame(setups(teams()), seed, 'stadium', 'duel');
  for (const p of s.players) p.hand = [];
  return s;
};
function place(s: GameState, seat: number, tile: number) {
  s.players[seat].tile = tile;
  s.players[seat].trail = [tile];
}
function rig(s: GameState, want: (probe: { rng: number }) => boolean) {
  for (let seed = 1; seed < 200000; seed++) if (want({ rng: seed })) { s.rng = seed; return; }
  throw new Error('no seed');
}
const rigMove = (s: GameState, n: number) => rig(s, (r) => 1 + randomInt(r, 6) === n);
const flagAt = (el: string) => board.tiles.find((t) => t.type === 'flag' && t.el === el)!.id;
/** 자리 seat 가 칸 tile 에서 자기 방향으로 n칸 간 칸 */
const ahead = (s: GameState, seat: number, tile: number, n: number) => {
  let id = tile;
  for (let i = 0; i < n; i++) id = nextOf(s, seat, board.tiles[id])[0];
  return id;
};

describe('the stadium (round board)', () => {
  it('is one closed loop of grid neighbours with two starts, four flags and a mirror layout', () => {
    expect(board.ring).toBe(true);
    expect(N).toBe(28);
    expect(board.goal).toBe(-1);
    expect(board.starts).toEqual([0, 14]);
    expect(board.dirs).toEqual([1, -1]);
    const seen = new Set<string>();
    for (const t of board.tiles) {
      expect(t.next).toEqual([(t.id + 1) % N]);
      const u = board.tiles[t.next[0]];
      expect(Math.abs(u.x - t.x) + Math.abs(u.y - t.y)).toBe(1);
      expect(t.x >= 0 && t.x < board.cols && t.y >= 0 && t.y < board.rows).toBe(true);
      expect(seen.has(`${t.x},${t.y}`)).toBe(false);
      seen.add(`${t.x},${t.y}`);
      if (t.type === 'weather' || t.type === 'flag') expect(t.el).toBeTruthy();
    }
    for (const st of board.starts!) expect(board.tiles[st].type).toBe('start');
    const flags = board.tiles.filter((t) => t.type === 'flag');
    expect(flags.map((t) => t.el).sort()).toEqual([...ELEMENTS].sort());
    // 두 사람이 반대로 돌아도 만나는 칸의 차례가 같다: k칸 앞 = 거울 칸
    for (let k = 1; k < 14; k++) {
      expect(board.tiles[k].type, `tile ${k}`).toBe(board.tiles[14 - k].type);
      expect(board.tiles[14 + k].type, `tile ${14 + k}`).toBe(board.tiles[(28 - k) % N].type);
    }
    expect(board.tiles.some((t) => t.type === 'arena')).toBe(true);
    // 감옥·비밀 통로·갈림길은 없다
    expect(board.tiles.some((t) => t.type === 'jail' || t.type === 'warp' || t.type === 'goal')).toBe(false);
  });

  it('is only for the 1:1 duel, and the duel only uses round boards', () => {
    expect(boardsFor('duel')).toEqual(['stadium']);
    for (const m of ['solo', 'duo', 'trio'] as ModeId[]) {
      expect(boardsFor(m)).not.toContain('stadium');
      expect(boardsFor(m).length).toBe(BOARD_IDS.length - 1);
    }
    expect(() => createGame(setups(teams()), 1, 'village', 'duel')).toThrow();
    expect(() => createGame(setups(teams()), 1, 'stadium', 'solo')).toThrow();
    expect(() => createGame(setups([...teams(), team(['sue', 'mos', 'ethi'])]), 1, 'stadium', 'duel')).toThrow();
    // 'random' 이나 맞지 않는 판을 고르면 그 판 방식의 판으로
    expect(boardFor('duel', 'random', () => 0)).toBe('stadium');
    expect(boardFor('duel', 'village', () => 0)).toBe('stadium');
    expect(boardFor('solo', 'stadium', () => 0)).toBe('village');
    expect(boardFor('solo', 'pirate', () => 0)).toBe('pirate');
  });
});

describe('1:1 duel', () => {
  it('is a 2-seat win/lose mode that is not a team mode', () => {
    expect(MODES.duel.seats).toBe(2);
    expect(isVersus({ mode: 'duel' })).toBe(true);
    expect(isTeamMode({ mode: 'duel' })).toBe(false);
    expect(isVersus({ mode: 'solo' })).toBe(false);
    expect(isVersus({ mode: 'duo' })).toBe(true);
    expect(roundsOf({ mode: 'duel' })).toBe(DUEL_ROUNDS);
    expect(matchCoins({ place: 1, wins: 0, kos: 0, team: isVersus({ mode: 'duel' }) })).toBe(TEAM_COINS.win);
  });

  it('starts the two players on opposite corners, running opposite ways, with neutral flags', () => {
    const s = createGame(setups(teams()), 9, 'stadium', 'duel');
    expect(s.players.map((p) => p.tile)).toEqual([0, 14]);
    expect(s.players.map((p) => p.side)).toEqual([0, 1]);
    expect(s.players.map((p) => p.hand.length)).toEqual([3, 3]);
    expect(s.flags).toHaveLength(4);
    expect(s.flags.every((f) => f.side === null)).toBe(true);
    expect([startOf(s, 0), startOf(s, 1)]).toEqual([0, 14]);
    expect([moveDir(s, 0), moveDir(s, 1)]).toEqual([1, -1]);
    expect(viewFor(s, 0).flags).toEqual(s.flags);
    // 다른 판에는 깃발이 없다
    expect(createGame(setups(teams()), 9, 'village', 'solo').flags).toEqual([]);
  });

  it('moves seat 0 forward and seat 1 backward around the loop', () => {
    const s = duel();
    rigMove(s, 3);
    ok(act(s, 0, { t: 'roll' }));
    expect(s.players[0].tile).toBe(3);
    rigMove(s, 4);
    ok(act(s, 1, { t: 'roll' }));
    expect(s.players[1].tile).toBe(10);
    // 0번을 지나 27번 쪽으로 이어진다
    const s2 = duel();
    place(s2, 0, 26);
    place(s2, 1, 14);
    rigMove(s2, 3);
    ok(act(s2, 0, { t: 'roll' }));
    expect(s2.players[0].tile).toBe(1);
  });

  it('takes a neutral flag, steals a foe flag, and heals on its own flag', () => {
    const water = flagAt('water');
    const s = duel();
    place(s, 0, water - 3);
    rigMove(s, 3);
    let ev = ok(act(s, 0, { t: 'roll' }));
    expect(find(ev, 'flag')).toMatchObject({ seat: 0, tile: water, el: 'water', from: null, heal: 0 });
    expect(s.flags.find((f) => f.tile === water)!.side).toBe(0);
    expect(flagCount(s, 0)).toBe(1);

    // 상대(1번, 거꾸로 돈다)가 멈추면 빼앗긴다
    place(s, 0, 20);
    place(s, 1, water + 2);
    rigMove(s, 2);
    ev = ok(act(s, 1, { t: 'roll' }));
    expect(find(ev, 'flag')).toMatchObject({ seat: 1, tile: water, from: 0, heal: 0 });
    expect(flagCount(s, 0)).toBe(0);
    expect(flagCount(s, 1)).toBe(1);

    // 내 깃발에 다시 멈추면 체력 회복(최대 체력을 넘지 않는다)
    const s2 = duel();
    s2.flags.find((f) => f.tile === water)!.side = 0;
    s2.players[0].hp = s2.players[0].maxHp - 2;
    place(s2, 0, water - 2);
    rigMove(s2, 2);
    ev = ok(act(s2, 0, { t: 'roll' }));
    expect(find(ev, 'flag')).toMatchObject({ from: 0, heal: Math.min(2, FLAG_HEAL) });
    expect(s2.players[0].hp).toBe(s2.players[0].maxHp);
  });

  it('wins at once with all four flags', () => {
    const s = duel();
    const last = flagAt('earth');
    for (const f of s.flags) if (f.tile !== last) f.side = 0;
    s.flags.find((f) => f.tile === last)!.side = 1;
    place(s, 0, last - 2);
    rigMove(s, 2);
    const ev = ok(act(s, 0, { t: 'roll' }));
    const end = find(ev, 'end')!;
    expect(end).toMatchObject({ reason: 'flags', winner: 0, side: 0 });
    expect(s.phase).toBe('ended');
    expect(resultPlace(s, 0)).toBe(1);
    expect(resultPlace(s, 1)).toBe(2);
  });

  it('draws a card each time a lap brings the player back to its own start', () => {
    const s = duel();
    place(s, 0, 26);
    place(s, 1, 10);
    rigMove(s, 4);
    const ev = ok(act(s, 0, { t: 'roll' }));
    expect(find(ev, 'lap')).toEqual({ e: 'lap', seat: 0 });
    expect(ev.findIndex((e) => e.e === 'lap')).toBeLessThan(ev.findIndex((e) => e.e === 'draw'));
    expect(s.players[0].hand.length).toBeGreaterThanOrEqual(1);
    expect(s.players[0].tile).toBe(2);
    // 상대의 출발 칸은 한 바퀴가 아니다
    const s2 = duel();
    place(s2, 0, 12);
    place(s2, 1, 20);
    rigMove(s2, 3);
    expect(find(ok(act(s2, 0, { t: 'roll' })), 'lap')).toBeUndefined();
  });

  it('keeps only a short trail on the loop', () => {
    const s = duel();
    s.players[0].trail = Array.from({ length: TRAIL_KEEP }, (_, i) => i % N);
    place(s, 1, 20);
    s.players[0].tile = 1;
    rigMove(s, 2);
    ok(act(s, 0, { t: 'roll' }));
    expect(s.players[0].trail.length).toBeLessThanOrEqual(TRAIL_KEEP);
    expect(s.players[0].trail[s.players[0].trail.length - 1]).toBe(s.players[0].tile);
  });

  it('meets head-on: passing the foe asks to fight', () => {
    const s = duel();
    place(s, 0, 1);
    place(s, 1, ahead(s, 0, 1, 2));
    rigMove(s, 4);
    const ev = ok(act(s, 0, { t: 'roll' }));
    expect(find(ev, 'meet')).toMatchObject({ seat: 0, foe: 1 });
    expect(s.phase).toBe('challenge');
    // 결투장에 선 상대는 피해 갈 수 없다
    const s2 = duel();
    const arena = board.tiles.find((t) => t.type === 'arena')!.id;
    place(s2, 0, arena - 2);
    place(s2, 1, arena);
    rigMove(s2, 4);
    expect(find(ok(act(s2, 0, { t: 'roll' })), 'clash')).toMatchObject({ a: 0, b: 1, forced: true });
  });

  it('after the last round: more flags win, then more health left', () => {
    const end = (setup: (s: GameState) => void) => {
      const s = duel();
      s.round = DUEL_ROUNDS;
      s.turn = 1;
      place(s, 0, 2);
      place(s, 1, 20);
      setup(s);
      rig(s, (r) => 1 + randomInt(r, 6) === 1);
      const ev = ok(act(s, 1, { t: 'roll' }));
      return { s, end: find(ev, 'end')! };
    };
    const a = end((s) => { s.flags[0].side = 1; s.flags[1].side = 1; s.flags[2].side = 0; });
    expect(a.end).toMatchObject({ reason: 'rounds', winner: 1 });
    const b = end((s) => { s.flags[0].side = 1; s.flags[1].side = 0; s.players[1].hp = 3; });
    expect(b.end).toMatchObject({ reason: 'rounds', winner: 0 });
    expect(b.s.ranking).toEqual([0, 1]);
  });

  it('ends when one team is knocked out', () => {
    const s = duel();
    place(s, 0, 5);
    place(s, 1, 8);
    s.players[1].hp = 1;
    s.players[0].team = team(['lodumani', 'dao', 'dizni'], 10);
    rigMove(s, 3);
    let ev = ok(act(s, 0, { t: 'roll' }));
    for (let i = 0; i < 4 && !find(ev, 'end'); i++) {
      if (s.phase === 'battle') ev = [...ev, ...ok(act(s, s.battle!.ready[0] ? 1 : 0, { t: 'battle', pick: { k: 'none' } }))];
    }
    const battle = find(ev, 'battle')!;
    expect(battle).toBeTruthy();
    if (battle.winner === 'a') expect(find(ev, 'end')).toMatchObject({ reason: 'ko', winner: 0 });
    else expect(s.phase).not.toBe('ended');
  });

  it('bots finish duels within the round limit, and use all the rules', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const ids = [0, 1].map((i) => team([0, 1, 2].map((k) => CHAR_IDS[(seed + i * 3 + k) % CHAR_IDS.length])));
      const { state, events } = playBotGame(seed * 31, ids, 'stadium', 'duel');
      const end = find(events, 'end')!;
      seen.add(end.reason);
      for (const e of events) seen.add(e.e);
      expect(state.round).toBeLessThanOrEqual(DUEL_ROUNDS + 1);
      expect(state.ranking).toHaveLength(2);
      expect(end.side).toBe(state.players[state.ranking![0]].side);
    }
    for (const k of ['flag', 'lap', 'battle', 'rounds']) expect(seen.has(k), k).toBe(true);
  });

  it('bots drop a water balloon when the foe is coming head-on', () => {
    const s = duel();
    s.players[0].hand = ['balloon'];
    place(s, 0, 2);
    place(s, 1, 5); // 1번은 거꾸로 돌아 3칸이면 2번 칸에 닿는다
    expect(botAction(s, 0)).toEqual({ t: 'item', slot: 0 });
    place(s, 1, 20); // 멀리
    expect(botAction(s, 0)).not.toEqual({ t: 'item', slot: 0 });
  });
});
