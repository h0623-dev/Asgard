import { describe, expect, it } from 'vitest';
import { BOARDS, CHAR_IDS, ITEMS, charStats, parseFace } from '../src/shared/data.ts';
import {
  MAX_ROUNDS, act, createGame, eventFor, itemBlockReason, standings, viewFor, type GameState,
} from '../src/shared/rules.ts';
import { playBotGame, setups, team } from './helpers/sim.ts';

const board = BOARDS.village;
const at = (x: number, y: number) => board.tiles.find((t) => t.x === x && t.y === y)!;
const four = () => setups([team(['dao', 'bazzi', 'dizni']), team(['marid', 'uni', 'kephi']), team(['sue', 'mos', 'ethi']), team(['lodumani', 'dao', 'bazzi'])]);
/** 특정 자리를 특정 칸에 둔다(지나온 길은 본길 기준으로 채움) */
function place(s: GameState, seat: number, tile: number) {
  const p = s.players[seat];
  const trail = [board.start];
  let cur = board.start;
  while (cur !== tile && trail.length < 200) { cur = board.tiles[cur].next[0]; trail.push(cur); }
  if (cur !== tile) { trail.push(tile); }
  p.tile = tile; p.trail = trail;
}

describe('board', () => {
  it('has a path from start to goal for every tile', () => {
    expect(board.tiles[board.start].type).toBe('start');
    expect(board.tiles[board.goal].type).toBe('goal');
    for (const t of board.tiles) expect(Number.isFinite(board.dist[t.id])).toBe(true);
    expect(board.dist[board.start]).toBeGreaterThan(50);
  });
  it('has two forks whose shortcut goes through a gate monster and saves 8 tiles', () => {
    const forks = board.tiles.filter((t) => t.next.length === 2);
    expect(forks).toHaveLength(2);
    for (const f of forks) {
      const gate = board.tiles[f.next[1]];
      expect(gate.type).toBe('gate');
      expect(gate.monster).toBeTruthy();
      const viaMain = board.dist[f.next[0]];
      const viaGate = board.dist[gate.id];
      expect(viaMain - viaGate).toBe(8);
    }
  });
  it('places tiles inside the grid without overlap', () => {
    const seen = new Set<string>();
    for (const t of board.tiles) {
      expect(t.x).toBeGreaterThanOrEqual(0); expect(t.x).toBeLessThan(board.cols);
      expect(t.y).toBeGreaterThanOrEqual(0); expect(t.y).toBeLessThan(board.rows);
      const k = `${t.x},${t.y}`; expect(seen.has(k)).toBe(false); seen.add(k);
    }
  });
});

describe('characters', () => {
  it('every character has 6 faces with exactly one star', () => {
    for (const id of CHAR_IDS) {
      const { faces } = charStats(id, 1);
      expect(faces).toHaveLength(6);
      expect(faces.filter((f) => parseFace(f).kind === 'star')).toHaveLength(1);
    }
  });
  it('levels add hp and raise the lowest attack face at 5 and 9', () => {
    expect(charStats('dao', 1).hp).toBe(10);
    expect(charStats('dao', 10).hp).toBe(19);
    expect(charStats('dao', 4).faces).toEqual(charStats('dao', 1).faces);
    expect(charStats('dao', 5).faces).toEqual(['2', '2', '3', '4', 's2', '*']);
    expect(charStats('dao', 9).faces).toEqual(['3', '2', '3', '4', 's2', '*']);
  });
});

describe('game flow', () => {
  it('rejects bad setups and out-of-turn actions', () => {
    expect(() => createGame(setups([team(['dao', 'bazzi', 'dizni'])]), 1)).toThrow();
    const s = createGame(four(), 1);
    expect(act(s, 1, { t: 'roll' }).ok).toBe(false);
    expect(act(s, 0, { t: 'branch', choice: 0 }).ok).toBe(false);
  });

  it('is deterministic for the same seed', () => {
    const teams = four().map((x) => x.team);
    const a = playBotGame(7, teams);
    const b = playBotGame(7, teams);
    expect(a.events).toEqual(b.events);
    expect(a.state.ranking).toEqual(b.state.ranking);
  });

  it('bot games always end with a full ranking, mostly by someone reaching the goal', () => {
    const teams = four().map((x) => x.team);
    let goals = 0;
    const rounds: number[] = [];
    for (let seed = 1; seed <= 60; seed++) {
      const { state, events } = playBotGame(seed, teams);
      expect(state.phase).toBe('ended');
      expect([...state.ranking!].sort()).toEqual([0, 1, 2, 3]);
      const end = events.at(-1)!;
      expect(end.e).toBe('end');
      if (end.e === 'end' && end.reason === 'goal') goals++;
      rounds.push(state.round);
      expect(state.round).toBeLessThanOrEqual(MAX_ROUNDS + 1);
    }
    const avg = rounds.reduce((a, b) => a + b, 0) / rounds.length;
    expect(goals).toBeGreaterThanOrEqual(55);
    // 한 판 목표 5~10분: 4명 × 평균 라운드 × 턴당 약 6초
    expect(avg).toBeGreaterThan(10);
    expect(avg).toBeLessThan(24);
  });

  it('pauses at a fork and continues on the chosen branch', () => {
    const s = createGame(four(), 3);
    const fork = at(4, 8);
    place(s, 0, board.tiles.find((t) => t.next[0] === fork.id)!.id);
    // 주사위가 몇이 나와도 갈림길을 지나므로 멈춘다(1이면 갈림길에 도착해 끝)
    let r = act(s, 0, { t: 'roll' });
    expect(r.ok).toBe(true);
    if (s.phase === 'branch') {
      expect(s.pending!.options).toEqual(fork.next);
      expect(act(s, 0, { t: 'roll' }).ok).toBe(false);
      expect(act(s, 0, { t: 'item', slot: 0 }).ok).toBe(false);
      r = act(s, 0, { t: 'branch', choice: 1 });
      expect(r.ok).toBe(true);
      // 지름길 첫 칸은 문지기: 지나가려면 싸운다(지면 2칸 뒤로)
      const gate = fork.next[1];
      expect(r.ok && r.events.some((e) => e.e === 'move' && e.path[0] === gate)).toBe(true);
    } else {
      expect(s.players[0].tile).toBe(fork.id);
    }
  });

  it('balloon traps stop passing opponents; a needle pops them', () => {
    const s = createGame(four(), 11);
    const trapTile = at(3, 12).id;
    place(s, 0, trapTile);
    s.players[0].hand = ['balloon'];
    expect(act(s, 0, { t: 'item', slot: 0 }).ok).toBe(true);
    expect(s.traps).toEqual([{ tile: trapTile, owner: 0, turns: 1 }]);
    // 자리 1이 출발점에서 함정 칸을 지나가게
    s.turn = 1; s.phase = 'act'; s.usedItem = false;
    s.players[1].tile = at(2, 12).id; s.players[1].trail = [board.start, at(1, 12).id, at(2, 12).id];
    const r = act(s, 1, { t: 'roll' });
    expect(r.ok && r.events.some((e) => e.e === 'trap' && e.seat === 1 && !e.needle)).toBe(true);
    expect(s.players[1].tile).toBe(trapTile);
    expect(s.players[1].skip).toBe(1);
    expect(s.traps).toHaveLength(0);

    const s2 = createGame(four(), 11);
    s2.traps = [{ tile: trapTile, owner: 0, turns: 1 }];
    s2.players[0].tile = at(2, 12).id; s2.players[0].trail = [board.start, at(1, 12).id, at(2, 12).id];
    s2.traps[0].owner = 3;
    s2.players[0].hand = ['needle'];
    const r2 = act(s2, 0, { t: 'roll' });
    expect(r2.ok && r2.events.some((e) => e.e === 'trap' && e.needle)).toBe(true);
    expect(s2.players[0].hand).not.toContain('needle');
    expect(s2.players[0].skip).toBe(0);
  });

  it('knocked-out teams return to their last rest stop with 60% hp and miss a turn', () => {
    const s = createGame(four(), 5);
    const p = s.players[1];
    const cp = at(8, 10).id;
    place(s, 1, at(5, 10).id);
    p.checkpoint = cp;
    p.hp = 1;
    s.players[0].hand = ['dart'];
    place(s, 0, at(1, 10).id);
    // 자리 0이 뒤에서 다트를 던진다(앞 8칸 안)
    place(s, 0, at(8, 11).id);
    const r = act(s, 0, { t: 'item', slot: 0 });
    expect(r.ok).toBe(true);
    expect(p.tile).toBe(cp);
    expect(p.hp).toBe(Math.ceil(p.maxHp * 0.6));
    expect(p.skip).toBe(1);
    expect(p.stats.kos).toBe(1);
  });

  it('validates item use', () => {
    const s = createGame(four(), 2);
    for (const seat of [1, 2, 3]) place(s, seat, at(4, 4).id);
    s.players[0].hand = ['ginseng', 'needle', 'dart'];
    expect(itemBlockReason(s, 0, 0)).toMatch(/가득/);
    expect(itemBlockReason(s, 0, 1)).toMatch(/저절로/);
    expect(itemBlockReason(s, 0, 2)).toMatch(/8칸/);
    s.players[0].hp -= 5;
    expect(itemBlockReason(s, 0, 0)).toBeNull();
    expect(act(s, 0, { t: 'item', slot: 0 }).ok).toBe(true);
    expect(itemBlockReason(s, 0, 0)).toMatch(/한 장/);
    expect(Object.values(ITEMS).every((i) => i.weight > 0)).toBe(true);
  });

  it('hides other teams\' cards in views and events', () => {
    const s = createGame(four(), 9);
    s.players[0].hand = ['shoe'];
    s.players[1].hand = ['dart', 'needle'];
    const v = viewFor(s, 0);
    expect(v.players[0].hand).toEqual(['shoe']);
    expect(v.players[1].hand).toEqual([null, null]);
    expect('rng' in v).toBe(false);
    expect(eventFor({ e: 'draw', seat: 1, item: 'dart' }, 0)).toEqual({ e: 'draw', seat: 1, item: undefined });
    expect(eventFor({ e: 'draw', seat: 1, item: 'dart' }, 1)).toEqual({ e: 'draw', seat: 1, item: 'dart' });
    expect(eventFor({ e: 'steal', from: 1, to: 2, items: ['dart'] }, 0)).toEqual({ e: 'steal', from: 1, to: 2, items: [undefined] });
  });

  it('battles when landing on an opponent', () => {
    let found = false;
    for (let seed = 1; seed <= 40 && !found; seed++) {
      const { events } = playBotGame(seed, four().map((x) => x.team));
      found = events.some((e) => e.e === 'battle' && e.kind === 'pvp');
    }
    expect(found).toBe(true);
  });

  it('ranks by goal, then distance, then hp', () => {
    const s = createGame(four(), 4);
    place(s, 2, at(4, 4).id);
    place(s, 1, at(0, 8).id);
    expect(standings(s).slice(0, 2)).toEqual([2, 1]);
  });
});
