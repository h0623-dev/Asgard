import { describe, expect, it } from 'vitest';
import {
  BOARDS, BOT_DECKS, CHAR_IDS, CHARACTERS, DECK_SIZE, DEFAULT_DECK, HAND_MAX, HAND_START, ITEMS, charStats, deckCount, deckError, deckList, type ItemId, type TileType,
} from '../src/shared/data.ts';
import {
  GAUGE_PER_STEP, HEAD_START, JAIL_TURNS, MAX_PUSH, MAX_ROUNDS, PEACE_TURNS, WEATHER_BONUS,
  act, battleBase, battleChoices, createGame, eventFor, itemBlockReason, leaderFoe, skillBlockReason, standings,
  teamPower, viewFor, waitingSeats, weatherMod, type GameEvent, type GameState,
} from '../src/shared/rules.ts';
import { randomInt } from '../src/shared/rng.ts';
import { playBotGame, setups, team } from './helpers/sim.ts';

const board = BOARDS.village;
const T = (id: number) => board.tiles[id];
const ofType = (type: TileType) => board.tiles.filter((t) => t.type === type);
const two = () => createGame(setups([team(['dizni', 'dao', 'bazzi']), team(['kephi', 'marid', 'uni'])]), 1);
const four = () => createGame(setups([
  team(['dao', 'bazzi', 'dizni']), team(['marid', 'uni', 'kephi']), team(['sue', 'mos', 'ethi']), team(['lodumani', 'dao', 'bazzi']),
]), 7);

/** 자리를 칸에 놓는다(지나온 길은 출발점부터의 길) */
function place(s: GameState, seat: number, tile: number) {
  const p = s.players[seat];
  p.tile = tile;
  p.trail = [...board.route[tile]];
}
/** 칸 id의 '한 칸 앞' 칸(본길 기준) */
const before = (tile: number) => board.tiles.find((t) => t.next.includes(tile))!.id;

/** 다음 rng 결과가 원하는 값이 되는 시드를 찾는다. want(r) 가 참이 되게 */
function rig(s: GameState, want: (probe: { rng: number }) => boolean) {
  for (let seed = 1; seed < 200000; seed++) {
    const probe = { rng: seed };
    if (want(probe)) { s.rng = seed; return; }
  }
  throw new Error('no seed');
}
const d6 = (r: { rng: number }) => 1 + randomInt(r, 6);
/** 이동 주사위 1개가 n이 나오게 */
const rigMove = (s: GameState, n: number) => rig(s, (r) => d6(r) === n);

/** 지금 상태에서 끝까지 이벤트 하나를 찾는다 */
const find = <K extends GameEvent['e']>(ev: GameEvent[], e: K) => ev.find((x) => x.e === e) as Extract<GameEvent, { e: K }> | undefined;
const ok = (r: ReturnType<typeof act>) => { if (!r.ok) throw new Error(r.error); return r.events; };

/** 손패를 정해 준다 */
const hand = (s: GameState, seat: number, items: ItemId[]) => { s.players[seat].hand = [...items]; };

describe('board', () => {
  it('reaches the goal from every tile and the main road is 68 steps', () => {
    expect(board.tiles[board.start].type).toBe('start');
    expect(board.tiles[board.goal].type).toBe('goal');
    for (const t of board.tiles) expect(Number.isFinite(board.dist[t.id])).toBe(true);
    expect(board.dist[board.start]).toBe(68);
  });
  it('has two forks whose two ways are the same length and merge again', () => {
    const forks = board.tiles.filter((t) => t.next.length === 2);
    expect(forks).toHaveLength(2);
    for (const f of forks) {
      const [x, y] = f.next;
      expect(board.dist[x]).toBe(board.dist[y]);
    }
  });
  it('pairs every warp with one other warp of the same label', () => {
    const warps = ofType('warp');
    expect(warps).toHaveLength(4);
    for (const w of warps) {
      const o = board.tiles[w.pair!];
      expect(o.type).toBe('warp');
      expect(o.label).toBe(w.label);
      expect(o.pair).toBe(w.id);
    }
  });
  it('gives each tile a route from the start that follows next links', () => {
    for (const t of board.tiles) {
      const r = board.route[t.id];
      expect(r[0]).toBe(board.start);
      expect(r[r.length - 1]).toBe(t.id);
      for (let i = 1; i < r.length; i++) expect(board.tiles[r[i - 1]].next).toContain(r[i]);
    }
  });
  it('places tiles inside the grid without overlap and has every tile kind', () => {
    const seen = new Set<string>();
    for (const t of board.tiles) {
      expect(t.x).toBeGreaterThanOrEqual(0);
      expect(t.x).toBeLessThan(board.cols);
      expect(t.y).toBeGreaterThanOrEqual(0);
      expect(t.y).toBeLessThan(board.rows);
      const k = `${t.x},${t.y}`;
      expect(seen.has(k)).toBe(false);
      seen.add(k);
    }
    const kinds: TileType[] = ['item', 'bless', 'curse', 'boost', 'jail', 'warp', 'fate', 'gauge', 'lucky', 'unlucky', 'weather', 'arena', 'joker'];
    for (const k of kinds) expect(ofType(k).length).toBeGreaterThan(0);
    for (const w of ofType('weather')) expect(w.el).toBeTruthy();
    for (const b of ofType('boost')) expect(b.n).toBeGreaterThan(0);
  });
});

describe('characters', () => {
  it('has stats and a skill for every character, and levels add hp, power and wit', () => {
    for (const id of CHAR_IDS) {
      const c = CHARACTERS[id];
      expect(c.atk + c.def + c.wit).toBeGreaterThan(4);
      expect(c.skill.cost).toBeGreaterThan(0);
      const s1 = charStats(id, 1);
      const s10 = charStats(id, 10);
      expect(s10.hp).toBe(s1.hp + 9); // 레벨마다 +1
      expect(s10.power).toBe(s1.power + 2); // 5·10레벨
      expect(s10.wit).toBe(s1.wit + 1); // 9레벨
      expect(s10.atk).toBe(s1.atk);
    }
  });
});

describe('game setup', () => {
  it('starts later seats a little ahead, with full hp and three cards', () => {
    const s = four();
    s.players.forEach((p, i) => {
      expect(p.trail.length - 1).toBe(HEAD_START[i]);
      expect(p.hp).toBe(p.maxHp);
      expect(p.hand).toHaveLength(HAND_START);
    });
    // 개인전 표는 봇끼리 재어 고른 값(3번 자리가 2칸이면 앞서서 1칸으로)
    expect(s.players.map((p) => p.trail.length - 1)).toEqual([0, 1, 1, 3]);
    expect(waitingSeats(s)).toEqual([0]);
  });
  it('is deterministic for the same seed', () => {
    const a = playBotGame(42, [team(['dao', 'bazzi', 'dizni']), team(['marid', 'uni', 'kephi']), team(['sue', 'mos', 'ethi'])]);
    const b = playBotGame(42, [team(['dao', 'bazzi', 'dizni']), team(['marid', 'uni', 'kephi']), team(['sue', 'mos', 'ethi'])]);
    expect(a.events).toEqual(b.events);
    expect(a.state.ranking).toEqual(b.state.ranking);
  });
  it('bot games end, mostly at the goal, in a sensible number of rounds', () => {
    let goal = 0;
    let rounds = 0;
    let battles = 0;
    const N = 60;
    for (let seed = 1; seed <= N; seed++) {
      const ids = [...CHAR_IDS];
      const teams = [0, 1, 2, 3].map((i) => team([0, 1, 2].map((k) => ids[(seed + i * 3 + k) % ids.length])));
      const { state, events } = playBotGame(seed * 31, teams);
      const end = find(events, 'end')!;
      if (end.reason === 'goal') goal++;
      rounds += state.round;
      battles += events.filter((e) => e.e === 'battle').length;
      expect(state.ranking).toHaveLength(4);
      expect(state.winner).toBe(state.ranking![0]);
    }
    expect(goal).toBeGreaterThan(N * 0.8);
    expect(rounds / N).toBeGreaterThan(10);
    expect(rounds / N).toBeLessThan(24);
    expect(battles / N).toBeGreaterThan(4);
  });
});

describe('moving', () => {
  it('moves by the die and fills the skill gauge per step', () => {
    const s = two();
    place(s, 0, board.start);
    place(s, 1, board.start);
    rigMove(s, 2);
    const ev = ok(act(s, 0, { t: 'roll' }));
    expect(find(ev, 'roll')!.total).toBe(2);
    expect(find(ev, 'move')!.path).toHaveLength(2);
    expect(s.players[0].gauge).toBe(2 * GAUGE_PER_STEP);
  });
  it('stops at a fork and continues on the chosen way', () => {
    const s = two();
    const fork = T(24).id;
    place(s, 0, before(fork));
    place(s, 1, board.start);
    rigMove(s, 3);
    const ev = ok(act(s, 0, { t: 'roll' }));
    expect(s.phase).toBe('branch');
    expect(find(ev, 'branch')!.steps).toBe(2);
    expect(act(s, 0, { t: 'roll' }).ok).toBe(false);
    ok(act(s, 0, { t: 'branch', choice: 1 }));
    expect(s.players[0].tile).toBe(T(70).id);
  });
  it('asks whether to fight when passing a foe, and passing goes on', () => {
    const s = two();
    const t = T(3).id;
    place(s, 0, T(1).id);
    place(s, 1, t);
    s.players[0].hand = [];
    s.players[1].hand = [];
    rigMove(s, 4);
    const ev = ok(act(s, 0, { t: 'roll' }));
    expect(find(ev, 'meet')).toMatchObject({ foe: 1, steps: 2 });
    expect(s.phase).toBe('challenge');
    ok(act(s, 0, { t: 'challenge', fight: false }));
    expect(s.players[0].tile).toBe(T(5).id);
  });
  it('fighting a passed foe and winning continues the move', () => {
    const s = two();
    place(s, 0, T(1).id);
    place(s, 1, T(3).id);
    s.players[0].hand = [];
    s.players[1].hand = [];
    rigMove(s, 4);
    ok(act(s, 0, { t: 'roll' }));
    // 이기도록 난수 고르기: 바로 끝나는 전투
    let ev: GameEvent[] = [];
    rig(s, (r) => {
      const t = structuredClone(s);
      t.rng = r.rng;
      const res = act(t, 0, { t: 'challenge', fight: true });
      const b = res.ok ? find(res.events, 'battle') : undefined;
      return !!b && b.winner === 'a';
    });
    ev = ok(act(s, 0, { t: 'challenge', fight: true }));
    const b = find(ev, 'battle')!;
    expect(b.winner).toBe('a');
    expect(s.players[0].tile).toBe(T(5).id);
  });
  it('forces a battle when passing a foe on an arena', () => {
    const s = two();
    const arena = T(19).id;
    place(s, 0, before(arena));
    place(s, 1, arena);
    s.players[0].hand = [];
    s.players[1].hand = [];
    rigMove(s, 3);
    const ev = ok(act(s, 0, { t: 'roll' }));
    expect(find(ev, 'clash')!.forced).toBe(true);
    expect(find(ev, 'battle')).toBeTruthy();
  });
  it('ends the game when a team reaches the goal', () => {
    const s = two();
    place(s, 0, before(board.goal));
    rigMove(s, 6);
    const ev = ok(act(s, 0, { t: 'roll' }));
    expect(find(ev, 'finish')!.seat).toBe(0);
    expect(find(ev, 'end')).toMatchObject({ reason: 'goal', winner: 0 });
    expect(s.phase).toBe('ended');
  });
  it('ends after the round limit', () => {
    const s = two();
    s.round = MAX_ROUNDS;
    s.turn = 1;
    place(s, 1, T(13).id);
    place(s, 0, board.start);
    rigMove(s, 1);
    const ev = ok(act(s, 1, { t: 'roll' }));
    expect(find(ev, 'end')?.reason).toBe('rounds');
  });
});

describe('battle', () => {
  type Battle = Extract<GameEvent, { e: 'battle' }>;
  /**
   * 0이 와서 1이 선 칸에 멈추게 하고, 무작위로 나온 카드·기술이 want 에 맞는 난수를 골라 그 전투를 치른다.
   * (전투 카드·기술은 사람이 고르지 않고 무작위로 나온다)
   */
  function fight(s: GameState, want: (b: Battle) => boolean = () => true): GameEvent[] {
    const t = T(13).id;
    place(s, 0, before(t));
    place(s, 1, t);
    rig(s, (r) => {
      const c = structuredClone(s);
      c.rng = r.rng;
      const res = act(c, 0, { t: 'roll' });
      if (!res.ok || find(res.events, 'roll')!.total !== 1) return false;
      const b = find(res.events, 'battle');
      return !!b && want(b);
    });
    return ok(act(s, 0, { t: 'roll' }));
  }

  it('picks cards and skills at random for both sides, never waits, and only offers what can be used', () => {
    const s = two();
    hand(s, 0, ['potion', 'potion', 'ginseng', 'star']);
    s.players[0].gauge = 100; // 디지니 괴력·다오 물풍선 한가득(전투 기술) — 배찌는 내 차례 기술이라 빠진다
    expect(battleChoices(s.players[0])).toEqual([
      { k: 'none' }, { k: 'card', slot: 0 }, { k: 'card', slot: 3 }, { k: 'skill', idx: 0 }, { k: 'skill', idx: 1 },
    ]);
    s.players[0].gauge = 0;
    expect(battleChoices(s.players[0])).toEqual([{ k: 'none' }, { k: 'card', slot: 0 }, { k: 'card', slot: 3 }]);
    hand(s, 1, []);
    s.players[1].gauge = 0;
    expect(battleChoices(s.players[1])).toEqual([{ k: 'none' }]);
    // 여러 번 싸우면 '안 씀'·물줄기·슈퍼스타가 모두 나온다
    const seen = new Set<string>();
    for (let seed = 1; seed <= 400 && seen.size < 3; seed++) {
      const t = two();
      hand(t, 0, ['potion', 'star']);
      hand(t, 1, []);
      t.players[0].gauge = 0;
      t.players[1].gauge = 0;
      place(t, 0, before(T(13).id));
      place(t, 1, T(13).id);
      t.rng = seed * 7919;
      const res = act(t, 0, { t: 'roll' });
      if (!res.ok) continue;
      const b = find(res.events, 'battle');
      if (!b) continue;
      expect(find(res.events, 'clash')).toBeTruthy();
      expect(b.b.pick).toBeNull();
      seen.add(b.a.pick?.card ?? 'none');
      expect(t.phase).not.toBe('battle');
      expect(t.battle).toBeNull();
    }
    expect([...seen].sort()).toEqual(['none', 'potion', 'star']);
  });
  it('resolves with damage = winner power + half the gap and push = gap', () => {
    const s = two();
    hand(s, 0, ['potion']);
    hand(s, 1, []);
    s.players[0].gauge = 0;
    s.players[1].gauge = 0;
    const ev = fight(s, (b) => b.a.pick?.card === 'potion');
    const b = find(ev, 'battle')!;
    const [W, L] = b.winner === 'a' ? [b.a, b.b] : [b.b, b.a];
    const wp = teamPower(s.players[W.seat]);
    expect(L.damage).toBe(wp + Math.floor(Math.abs(b.a.total - b.b.total) / 2));
    if (L.hpAfter > 0) expect(L.push).toBe(Math.min(Math.abs(b.a.total - b.b.total), MAX_PUSH));
    expect(b.a.dice).toHaveLength(battleBase(s, 0, 'atk').dice + 1);
    expect(b.b.dice).toHaveLength(battleBase(s, 1, 'def').dice);
    expect(b.a.total).toBe(b.a.dice.reduce((x, y) => x + y, 0) + b.a.wit + b.a.weather + b.a.bond + b.a.bonus);
    expect(b.a.bond).toBe(1); // 디지니·다오·배찌: 단짝(전투 +1)
    expect(s.players[0].hand).toHaveLength(0);
  });
  it('keeps the card when "none" comes up', () => {
    const s = two();
    hand(s, 0, ['potion']);
    hand(s, 1, []);
    s.players[0].gauge = 0;
    s.players[1].gauge = 0;
    const b = find(fight(s, (x) => x.a.pick === null), 'battle')!;
    expect(b.a.dice).toHaveLength(battleBase(s, 0, 'atk').dice);
    expect(s.players[0].hand).toEqual(['potion']);
  });
  it('shield stops damage, guard (kephi) stops damage and push', () => {
    for (const use of ['shield', 'guard'] as const) {
      const s = two();
      hand(s, 0, []);
      hand(s, 1, ['shield']);
      s.players[0].gauge = 0;
      s.players[1].gauge = 100;
      const b = find(fight(s, (x) => x.winner === 'a' && (use === 'shield' ? x.b.pick?.card === 'shield' : x.b.pick?.skill === 'kephi')), 'battle')!;
      expect(b.b.damage).toBe(0);
      expect(b.b.hpAfter).toBe(s.players[1].maxHp);
      expect(b.b.blocked).toBe(use);
      if (use === 'guard') expect(b.b.push).toBe(0);
    }
  });
  it('devil swaps the final totals', () => {
    const s = two();
    hand(s, 0, ['devil']);
    hand(s, 1, []);
    s.players[0].gauge = 0;
    s.players[1].gauge = 0;
    const b = find(fight(s, (x) => x.a.pick?.card === 'devil'), 'battle')!;
    expect(b.swapped).toBe(true);
    expect(b.a.total).toBe(b.b.before);
    expect(b.b.total).toBe(b.a.before);
  });
  it('super star turns the lowest two dice into 6', () => {
    const s = two();
    hand(s, 0, ['star']);
    hand(s, 1, []);
    s.players[0].gauge = 0;
    s.players[1].gauge = 0;
    const b = find(fight(s, (x) => x.a.pick?.card === 'star'), 'battle')!;
    expect(b.a.changed.length).toBeGreaterThan(0);
    for (const i of b.a.changed) expect(b.a.dice[i]).toBe(6);
  });
  it('a battle skill spends gauge, and only comes up with enough gauge', () => {
    const s = two();
    hand(s, 0, []);
    hand(s, 1, []);
    s.players[0].gauge = 100; // 디지니(공격 자리) 괴력 50
    s.players[1].gauge = 0;
    const b = find(fight(s, (x) => x.a.pick?.skill === 'dizni'), 'battle')!;
    expect(b.a.bonus).toBe(7);
    expect(b.a.pick).toMatchObject({ skill: 'dizni', cost: 50 });
    expect(s.players[0].gauge).toBe(50); // 움직이며 찬 게이지는 100에서 멈춘 뒤 50을 쓴다
    expect(battleChoices({ ...s.players[0], gauge: 49 })).toEqual([{ k: 'none' }]);
  });
  it('retires a team at 0 hp and two knockouts win the game', () => {
    const s = four();
    s.players.forEach((p) => { p.hand = []; });
    s.players[2].out = true;
    s.outs.push(2);
    s.players[0].stats.kos = 1;
    s.players[1].hp = 1;
    place(s, 1, T(13).id);
    place(s, 0, before(T(13).id));
    rig(s, (r) => {
      const t = structuredClone(s);
      t.rng = r.rng;
      const res = act(t, 0, { t: 'roll' });
      return res.ok && find(res.events, 'battle')?.winner === 'a' && find(res.events, 'roll')!.total === 1;
    });
    const ev = ok(act(s, 0, { t: 'roll' }));
    expect(find(ev, 'out')).toMatchObject({ seat: 1, by: 0 });
    expect(find(ev, 'end')).toMatchObject({ reason: 'ko', winner: 0 });
    expect(s.players[1].out).toBe(true);
    // 순위: 승자 → 살아남은 팀 → 늦게 탈락한 팀
    expect(s.ranking).toEqual([0, 3, 1, 2]);
  });
  it('applies weather +2 for the same element and -2 for the rival', () => {
    expect(weatherMod('water', 'dao')).toBe(WEATHER_BONUS);
    expect(weatherMod('fire', 'dao')).toBe(-WEATHER_BONUS);
    expect(weatherMod('wind', 'dao')).toBe(0);
    expect(weatherMod(null, 'dao')).toBe(0);
  });
});

describe('tiles', () => {
  /** 0번 자리를 칸 바로 앞에 두고 1칸 굴린다 */
  function stepOn(tile: number, setup?: (s: GameState) => void) {
    const s = two();
    place(s, 0, before(tile));
    place(s, 1, board.start);
    setup?.(s);
    rigMove(s, 1);
    const ev = ok(act(s, 0, { t: 'roll' }));
    return { s, ev, p: s.players[0] };
  }

  it('present gives one card; bless fills to five; curse takes all', () => {
    let r = stepOn(T(2).id, (s) => hand(s, 0, []));
    expect(r.p.hand).toHaveLength(1);
    r = stepOn(T(22).id, (s) => hand(s, 0, ['shoe']));
    expect(r.p.hand).toHaveLength(HAND_MAX);
    r = stepOn(T(33).id, (s) => hand(s, 0, ['shoe', 'potion']));
    expect(r.p.hand).toHaveLength(0);
    expect(find(r.ev, 'tile')!.lost).toBe(2);
  });
  it('water current moves on once per turn', () => {
    const boost = T(6).id;
    const { ev, p } = stepOn(boost);
    expect(find(ev, 'boost')!.steps).toBe(3);
    expect(board.route[p.tile].length - board.route[boost].length).toBe(3);
  });
  it('jail holds for three turns and doubles let you out; a needle frees you at once', () => {
    const jail = T(14).id;
    let r = stepOn(jail, (s) => hand(s, 0, []));
    expect(r.p.jail).toBe(JAIL_TURNS);
    expect(itemBlockReason(r.s, 0, 0)).toBeTruthy();
    // 상대 차례 넘기기
    r.s.turn = 0;
    rig(r.s, (x) => d6(x) === d6(x));
    const ev = ok(act(r.s, 0, { t: 'roll' }));
    expect(find(ev, 'escape')!.ok).toBe(true);
    expect(r.p.jail).toBe(0);
    r = stepOn(jail, (s) => hand(s, 0, ['needle']));
    expect(r.p.jail).toBe(0);
    expect(find(r.ev, 'jail')!.needle).toBe(true);
    expect(r.p.hand).toHaveLength(0);
  });
  it('a failed escape uses up one jail turn', () => {
    const r = stepOn(T(14).id, (s) => hand(s, 0, []));
    r.s.turn = 0;
    rig(r.s, (x) => d6(x) !== d6(x));
    const ev = ok(act(r.s, 0, { t: 'roll' }));
    expect(find(ev, 'escape')).toMatchObject({ ok: false, left: JAIL_TURNS - 1 });
  });
  it('warp jumps to its pair and resets the trail', () => {
    const w = T(15).id;
    const { p, ev } = stepOn(w);
    expect(find(ev, 'jump')).toMatchObject({ reason: 'warp', to: board.tiles[w].pair });
    expect(p.trail).toEqual(board.route[p.tile]);
  });
  it('fate dice: same → 2 cards, small gap → back 3, big → back 6, 5 → start', () => {
    const fate = T(62).id;
    const want = { 0: 'lucky', 1: 'back3', 3: 'back6', 5: 'start' } as const;
    for (const [gap, result] of Object.entries(want)) {
      const s = two();
      place(s, 0, before(fate));
      place(s, 1, board.start);
      hand(s, 0, []);
      // 이동 주사위 1, 다음 두 주사위의 차이가 gap
      rig(s, (r) => d6(r) === 1 && Math.abs(d6(r) - d6(r)) === Number(gap));
      const ev = ok(act(s, 0, { t: 'roll' }));
      expect(find(ev, 'fate')!.result).toBe(result);
      const p = s.players[0];
      if (result === 'lucky') expect(p.hand).toHaveLength(2);
      if (result === 'back3') expect(p.trail).toHaveLength(board.route[fate].length - 3);
      if (result === 'back6') expect(p.trail).toHaveLength(board.route[fate].length - 6);
      if (result === 'start') expect(p.tile).toBe(board.start);
    }
  });
  it('stardust fills the gauge; lucky and cloudy set the next move die range', () => {
    let r = stepOn(T(12).id);
    expect(r.p.gauge).toBe(GAUGE_PER_STEP + 25);
    r = stepOn(T(4).id);
    expect(r.p.luck).toBe('hi');
    r = stepOn(T(18).id);
    expect(r.p.luck).toBe('lo');
    // 먹구름 다음 이동은 1~3
    for (let seed = 1; seed < 40; seed++) {
      const s = two();
      place(s, 0, T(13).id);
      s.players[1].tile = board.start;
      s.players[0].luck = 'lo';
      s.rng = seed;
      const ev = ok(act(s, 0, { t: 'roll' }));
      const roll = find(ev, 'roll')!;
      expect(roll.dice[0]).toBeLessThanOrEqual(3);
      expect(s.players[0].luck).toBe(null);
    }
  });
  it('weather tiles change the weather', () => {
    const { s } = stepOn(T(9).id);
    expect(s.weather).toBe('water');
  });
  it('joker acts as some other tile', () => {
    const { ev } = stepOn(T(26).id);
    const j = find(ev, 'joker')!;
    expect(['item', 'bless', 'curse', 'gauge', 'lucky', 'unlucky', 'jail', 'fate']).toContain(j.as);
  });
});

describe('cards and skills', () => {
  it('banana pushes the leading foe back three; turtle slows the leader', () => {
    const s = two();
    hand(s, 0, ['banana', 'turtle']);
    place(s, 1, T(13).id);
    expect(leaderFoe(s, 0)).toBe(1);
    const before3 = s.players[1].trail.length;
    const ev = ok(act(s, 0, { t: 'item', slot: 0 }));
    expect(find(ev, 'push')!.reason).toBe('banana');
    expect(s.players[1].trail).toHaveLength(before3 - 3);
    expect(itemBlockReason(s, 0, 0)).toBeTruthy(); // 한 턴 한 장
    s.usedItem = false;
    ok(act(s, 0, { t: 'item', slot: 0 }));
    expect(s.players[1].luck).toBe('lo');
  });
  it('battle cards cannot be used on your turn and auto cards never', () => {
    const s = two();
    hand(s, 0, ['potion', 'needle']);
    expect(itemBlockReason(s, 0, 0)).toBeTruthy();
    expect(itemBlockReason(s, 0, 1)).toBeTruthy();
  });
  it('owl keeps battles away for a few turns', () => {
    const s = two();
    hand(s, 0, ['owl']);
    ok(act(s, 0, { t: 'item', slot: 0 }));
    expect(s.players[0].peace).toBe(PEACE_TURNS);
    const t = T(13).id;
    place(s, 0, before(t));
    place(s, 1, t);
    rigMove(s, 1);
    const ev = ok(act(s, 0, { t: 'roll' }));
    expect(find(ev, 'clash')).toBeUndefined();
    expect(s.players[0].peace).toBe(PEACE_TURNS - 1);
  });
  it('a water balloon trap stops the next foe who walks over it', () => {
    const s = two();
    hand(s, 0, ['balloon']);
    place(s, 0, T(13).id);
    ok(act(s, 0, { t: 'item', slot: 0 }));
    expect(s.traps).toHaveLength(1);
    place(s, 0, board.start);
    rigMove(s, 1);
    ok(act(s, 0, { t: 'roll' }));
    // 상대 차례: 함정 앞에서 지나가기
    expect(s.turn).toBe(1);
    hand(s, 1, []);
    place(s, 1, before(before(T(13).id)));
    rigMove(s, 4);
    const ev = ok(act(s, 1, { t: 'roll' }));
    expect(find(ev, 'trap')).toMatchObject({ owner: 0, turns: 1 });
    expect(s.players[1].tile).toBe(T(13).id);
  });
  it('turn skills need gauge; bazzi adds a move die', () => {
    const s = two();
    expect(skillBlockReason(s, 0, 2)).toBeTruthy(); // 게이지 0
    s.players[0].gauge = 50; // 배찌 날쌘 발 50
    place(s, 1, board.start);
    ok(act(s, 0, { t: 'skill', idx: 2 }));
    expect(s.players[0].gauge).toBe(0);
    const ev = ok(act(s, 0, { t: 'roll' }));
    expect(find(ev, 'roll')!.dice).toHaveLength(2);
  });
});

describe('views', () => {
  it('hides other hands and card draws', () => {
    const s = two();
    const v = viewFor(s, 0);
    expect(v.players[0].hand.every((x) => x !== null)).toBe(true);
    expect(v.players[1].hand.every((x) => x === null)).toBe(true);
    expect((v as unknown as Record<string, unknown>).rng).toBeUndefined();
    const e: GameEvent = { e: 'draw', seat: 1, item: 'shoe' };
    expect((eventFor(e, 0) as { item?: string }).item).toBeUndefined();
    expect((eventFor(e, 1) as { item?: string }).item).toBe('shoe');
  });
  it('standings rank finished first, then by distance', () => {
    const s = four();
    place(s, 2, T(53).id);
    place(s, 1, T(33).id);
    expect(standings(s).slice(0, 2)).toEqual([2, 1]);
  });
  it('every item has a use and a deck limit', () => {
    for (const it of Object.values(ITEMS)) expect(it.max).toBeGreaterThan(0);
  });
  it('shows my deck and how many cards are left in the pile, but not the order or other decks', () => {
    const s = two();
    const v = viewFor(s, 0);
    expect(v.players[0].deck).toEqual(s.players[0].deck);
    expect(v.players[0].pile).toBe(s.players[0].pile.length);
    expect(v.players[1].deck).toEqual([]);
    expect(v.players[1].pile).toBe(s.players[1].pile.length);
    expect(viewFor(s, -1).players.every((p) => p.deck.length === 0)).toBe(true);
  });
});

describe('card decks', () => {
  const lists = (cards: Partial<Record<ItemId, number>>) => deckList(cards);
  it('draws the starting hand from the shuffled deck', () => {
    const deck = lists({ shoe: 3, potion: 3, shield: 3, ginseng: 3, banana: 3 });
    const s = createGame([...setups([team(['dizni', 'dao', 'bazzi']), team(['kephi', 'marid', 'uni'])])].map((x, i) => (i === 0 ? { ...x, deck } : x)), 7);
    const p = s.players[0];
    expect(p.deck).toEqual(deck);
    expect(p.hand).toHaveLength(HAND_START);
    expect(p.pile).toHaveLength(DECK_SIZE - HAND_START);
    // 손패와 더미를 합치면 덱 그대로
    expect([...p.hand, ...p.pile].sort()).toEqual([...deck].sort());
    // 다른 자리는 덱이 없으니 기본 덱
    expect(s.players[1].deck).toEqual(deckList(DEFAULT_DECK));
  });

  it('a whole deck comes out once before it is shuffled again', () => {
    const deck = deckList(BOT_DECKS[1]);
    const s = createGame([...setups([team(['dizni', 'dao', 'bazzi']), team(['kephi', 'marid', 'uni'])])].map((x) => ({ ...x, deck })), 11);
    const p = s.players[0];
    const seen = [...p.hand];
    // 선물 상자 칸을 밟을 때마다 1장(손패는 비워 둔다)
    for (let i = 0; seen.length < DECK_SIZE * 2; i++) {
      p.hand = [];
      p.skip = 0; p.jail = 0;
      place(s, 0, before(T(2).id));
      place(s, 1, board.start);
      Object.assign(s, { turn: 0, phase: 'act', usedItem: false, usedSkill: false, move: null, pending: null, challenge: null, battle: null });
      rigMove(s, 1);
      for (const e of ok(act(s, 0, { t: 'roll' }))) if (e.e === 'draw' && e.seat === 0 && e.item) seen.push(e.item);
      if (i > 100) throw new Error('too many');
    }
    expect([...seen.slice(0, DECK_SIZE)].sort()).toEqual([...deck].sort());
    expect([...seen.slice(DECK_SIZE, DECK_SIZE * 2)].sort()).toEqual([...deck].sort());
  });

  it('a deck that breaks the rules is replaced by the default deck', () => {
    const bad: ItemId[][] = [
      Array(DECK_SIZE).fill('star'),
      deckList(DEFAULT_DECK).slice(1),
      [...deckList(DEFAULT_DECK).slice(1), 'nope' as ItemId],
    ];
    for (const deck of bad) {
      const s = createGame(setups([team(['dizni', 'dao', 'bazzi']), team(['kephi', 'marid', 'uni'])]).map((x) => ({ ...x, deck })), 3);
      expect(s.players[0].deck).toEqual(deckList(DEFAULT_DECK));
    }
  });

  it('checks deck rules', () => {
    expect(deckError(DEFAULT_DECK)).toBeNull();
    for (const d of BOT_DECKS) expect(deckError(d)).toBeNull();
    expect(deckCount(DEFAULT_DECK)).toBe(DECK_SIZE);
    expect(deckError({ ...DEFAULT_DECK, star: 3, shoe: 0 })).toMatch(/2장까지/);
    expect(deckError({ ...DEFAULT_DECK, shoe: 3 })).toMatch(/15장이어야/);
    expect(deckError({ ...DEFAULT_DECK, shoe: -1 })).toMatch(/장수/);
    expect(deckError({ ...DEFAULT_DECK, shoe: 1.5 })).toMatch(/장수/);
    expect(deckError({ x: 1 })).toMatch(/없는 카드/);
    expect(deckError(null)).not.toBeNull();
    expect(deckError([])).not.toBeNull();
  });
});
