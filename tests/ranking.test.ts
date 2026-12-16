import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer } from 'ws';
import { GameServer, publicId } from '../server/game-server.ts';
import { SqliteStore } from '../server/sqlite.ts';
import { MemoryStore, type ProfileStore } from '../server/store.ts';
import { PLACE_COINS, RECENT_MAX, applyMatch, newProfile, repairProfile, rollSeason, type Profile } from '../src/shared/progression.ts';
import { RANK_START, rankDelta, seasonEnd, seasonName, seasonOf, softReset, tierOf } from '../src/shared/ranking.ts';
import { Client as WsClient } from './helpers/ws-client.ts';

/** 2026-12-01 0시(대한민국 시간) */
const DEC1 = Date.UTC(2026, 10, 30, 15);

describe('ranking rules', () => {
  it('tiers follow the points', () => {
    expect(tierOf(0).id).toBe('bronze');
    expect(tierOf(RANK_START).id).toBe('bronze');
    expect(tierOf(1050).id).toBe('silver');
    expect(tierOf(1149).id).toBe('silver');
    expect(tierOf(1150).id).toBe('gold');
    expect(tierOf(1700).id).toBe('master');
    expect(tierOf(9999).name).toBe('마스터');
  });

  it('seasons are calendar months in Korean time', () => {
    expect(seasonOf(DEC1 - 1)).toBe('2026-11');
    expect(seasonOf(DEC1)).toBe('2026-12');
    expect(seasonEnd('2026-11')).toBe(DEC1);
    expect(seasonEnd('2026-12')).toBe(Date.UTC(2026, 11, 31, 15));
    expect(seasonOf(seasonEnd('2026-12'))).toBe('2027-01');
    expect(seasonName('2026-12')).toBe('2026년 12월 시즌');
  });

  it('points move by place, and half as much without other people', () => {
    expect([1, 2, 3, 4].map((p) => rankDelta(p, false, 3))).toEqual([24, 8, -8, -16]);
    expect([1, 2, 3, 4].map((p) => rankDelta(p, false, 0))).toEqual([12, 4, -4, -8]);
    expect(rankDelta(1, true, 1)).toBe(16);
    expect(rankDelta(2, true, 1)).toBe(-12);
    expect(rankDelta(2, true, 0)).toBe(-6);
    expect(softReset(1400)).toBe(1200);
    expect(softReset(900)).toBe(950);
    expect(softReset(1001)).toBe(1000);
  });
});

describe('match records', () => {
  const base = () => newProfile('a', '물풍선1', 0);
  const rank = { kind: 'rank' as const, mode: 'solo' as const, board: 'village' as const, at: DEC1 + 1000, otherHumans: 3 };

  it('a ranked match moves points, keeps a record and per-mode stats', () => {
    const { profile, coins, delta } = applyMatch(base(), { place: 1, wins: 2, kos: 1, ...rank });
    expect(delta).toBe(24);
    expect(coins).toBe(PLACE_COINS[0] + 2 * 5 + 10);
    expect(profile.rank).toEqual({ season: '2026-12', points: RANK_START + 24, games: 1, wins: 1, best: RANK_START + 24 });
    expect(profile.recent[0]).toEqual({ at: DEC1 + 1000, kind: 'rank', mode: 'solo', board: 'village', place: 1, coins, delta: 24 });
    expect(profile.stats.modes.solo).toEqual({ games: 1, wins: 1 });
    expect(profile.stats).toMatchObject({ games: 1, firsts: 1 });
  });

  it('friendly and practice matches keep points; practice pays half', () => {
    const friendly = applyMatch(base(), { place: 2, wins: 0, kos: 0, ...rank, kind: 'room' });
    expect(friendly.delta).toBeUndefined();
    expect(friendly.profile.rank.games).toBe(0);
    expect(friendly.profile.recent[0]).toMatchObject({ kind: 'room', place: 2, coins: PLACE_COINS[1] });
    const practice = applyMatch(base(), { place: 1, wins: 0, kos: 0, ...rank, kind: 'practice' });
    expect(practice.coins).toBe(PLACE_COINS[0] / 2);
    expect(practice.profile.rank.points).toBe(RANK_START);
  });

  it('leaving a ranked match counts as last with no coins; points never drop below 0', () => {
    const left = applyMatch(base(), { place: 4, wins: 3, kos: 1, ...rank, left: true });
    expect(left.coins).toBe(0);
    expect(left.delta).toBe(-16);
    expect(left.profile.recent[0]).toMatchObject({ place: 4, coins: 0, delta: -16, left: true });
    expect(left.profile.stats.firsts).toBe(0);
    const low: Profile = { ...base(), rank: { season: '2026-12', points: 5, games: 3, wins: 0, best: 1000 } };
    const r = applyMatch(low, { place: 4, wins: 0, kos: 0, ...rank });
    expect(r.profile.rank.points).toBe(0);
    expect(r.delta).toBe(-5);
  });

  it('keeps only the latest records', () => {
    let p = base();
    for (let i = 0; i < RECENT_MAX + 5; i++) p = applyMatch(p, { place: 2, wins: 0, kos: 0, ...rank, at: DEC1 + i }).profile;
    expect(p.recent).toHaveLength(RECENT_MAX);
    expect(p.recent[0].at).toBe(DEC1 + RECENT_MAX + 4);
  });

  it('a new season pays the tier reward once and halves the distance to the start', () => {
    const p: Profile = { ...base(), coins: 10, rank: { season: '2026-11', points: 1200, games: 7, wins: 3, best: 1260 } };
    const { profile, ended } = rollSeason(p, DEC1);
    expect(ended).toEqual({ season: '2026-11', points: 1200, tier: 'gold', games: 7, wins: 3, reward: 200 });
    expect(profile.coins).toBe(210);
    expect(profile.rank).toEqual({ season: '2026-12', points: 1100, games: 0, wins: 0, best: 1260 });
    expect(profile.seasons).toEqual([ended]);
    expect(rollSeason(profile, DEC1 + 5).profile).toBe(profile); // 같은 시즌이면 그대로
    // 랭크전을 안 한 시즌은 보상 없음
    const idle = rollSeason({ ...base(), rank: { season: '2026-11', points: 1100, games: 0, wins: 0, best: 1100 } }, DEC1);
    expect(idle.ended).toBeUndefined();
    expect(idle.profile.rank.points).toBe(1050);
    // 처음 하는 사람은 시작 점수 그대로
    expect(rollSeason(base(), DEC1).profile.rank).toMatchObject({ season: '2026-12', points: RANK_START });
  });

  it('repairs profiles saved before ranking existed', () => {
    const old = { id: 'o', name: '옛손님', coins: 50, chars: { dao: 2 }, team: ['dao'], stats: { games: 4, firsts: 1 }, createdAt: 1 } as unknown as Profile;
    const p = repairProfile(old);
    expect(p.rank).toEqual({ season: '', points: RANK_START, games: 0, wins: 0, best: RANK_START });
    expect(p.recent).toEqual([]);
    expect(p.seasons).toEqual([]);
    expect(p.stats.modes).toEqual({});
    const bad = repairProfile({ ...p, recent: [{ at: 1, kind: 'nope', mode: 'solo', board: 'village', place: 1, coins: 1 }] } as unknown as Profile);
    expect(bad.recent).toEqual([]);
  });
});

const stores: [string, () => ProfileStore][] = [
  ['memory', () => new MemoryStore()],
  ['sqlite', () => new SqliteStore(':memory:')],
];
for (const [kind, make] of stores) {
  describe(`ranking (${kind} store)`, () => {
    it('lists this season by points and finds a rank', () => {
      const st = make();
      const set = (points: number, games: number, season = '2026-12') => {
        const [, p] = st.create(1);
        st.save({ ...p, rank: { season, points, games, wins: 0, best: points } });
        return p.id;
      };
      const a = set(1100, 3);
      const b = set(1300, 2);
      const c = set(1100, 9);
      set(2000, 5, '2026-11'); // 지난 시즌
      set(1500, 0); // 랭크전을 안 함
      st.create(1); // 아무것도 안 함
      const top = st.ranking('2026-12', 10);
      expect(top.map((p) => p.id)).toEqual([b, c, a]);
      expect(st.ranking('2026-12', 1).map((p) => p.id)).toEqual([b]);
      expect(st.rankOf('2026-12', 1300)).toBe(1);
      expect(st.rankOf('2026-12', 1100)).toBe(2);
      expect(st.rankOf('2026-12', 1000)).toBe(4);
      st.delete(b);
      expect(st.rankOf('2026-12', 1100)).toBe(1);
      st.close();
    });
  });
}

let http: Server;
let game: GameServer;
let store: MemoryStore;
let url = '';
class Client extends WsClient { constructor() { super(url); } }

beforeAll(async () => {
  store = new MemoryStore();
  game = new GameServer({ store, animScale: 0, botThinkMs: 0, turnSeconds: 0.05, battleSeconds: 0.05, queueSeconds: 0.2, plazaMs: 50 });
  http = createServer();
  game.attach(new WebSocketServer({ server: http, path: '/ws' }));
  await new Promise<void>((r) => http.listen(0, r));
  url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws`;
});
afterAll(() => { game.close(); http.close(); });

describe('ranking server', () => {
  it('a quick match is ranked: points move (half with only bots) and the ranking shows me', async () => {
    const a = new Client();
    const w = await a.hello();
    a.send({ t: 'ranking' });
    const empty = await a.wait('ranking');
    expect(empty.season).toBe(seasonOf(Date.now()));
    expect(empty.me).toBeNull();
    a.send({ t: 'quick' });
    await a.wait('start', () => true, 3000);
    const res = await a.wait('result', () => true, 20000);
    expect(res.kind).toBe('rank');
    expect(res.delta).toBe(rankDelta(res.place, false, 0));
    expect(res.profile.rank).toMatchObject({ season: seasonOf(Date.now()), points: RANK_START + res.delta!, games: 1 });
    expect(res.profile.recent[0]).toMatchObject({ kind: 'rank', mode: 'solo', place: res.place, delta: res.delta });
    expect(res.profile.coins).toBe(w.profile.coins + res.coins);
    await new Promise((r) => setTimeout(r, 50));
    a.send({ t: 'ranking' });
    const list = await a.wait('ranking');
    expect(list.me).toEqual({ rank: expect.any(Number), points: res.profile.rank.points });
    // 캐시는 10초라 방금 판이 안 보일 수 있다. 저장소에는 바로 들어간다
    expect(store.ranking(list.season, 100).some((p) => p.id === w.profile.id)).toBe(true);
    a.close();
  }, 25000);

  it('practice and rooms leave points alone', async () => {
    const a = new Client();
    await a.hello();
    a.send({ t: 'practice' });
    const res = await a.wait('result', () => true, 20000);
    expect(res.kind).toBe('practice');
    expect(res.delta).toBeUndefined();
    expect(res.profile.rank.games).toBe(0);
    expect(res.profile.recent[0]).toMatchObject({ kind: 'practice' });
    a.close();
  }, 25000);

  it('leaving a ranked match records last place without coins', async () => {
    const a = new Client();
    const w = await a.hello();
    a.send({ t: 'quick' });
    await a.wait('start', () => true, 3000);
    a.send({ t: 'leave' });
    const p = await a.wait('profile');
    await a.wait('left');
    expect(p.profile.recent[0]).toMatchObject({ kind: 'rank', place: 4, coins: 0, delta: -8, left: true });
    expect(p.profile.rank.points).toBe(RANK_START - 8);
    expect(p.profile.coins).toBe(w.profile.coins);
    expect(store.byId(w.profile.id)?.rank.points).toBe(RANK_START - 8);
    // 판이 끝나도 나간 사람에게는 더 주지 않는다
    await new Promise((r) => setTimeout(r, 300));
    expect(a.msgs.some((m) => m.t === 'result')).toBe(false);
    a.close();
  }, 25000);

  it('the first visit in a new season pays the last season reward', async () => {
    const [token, p] = store.create(1);
    const last = seasonOf(seasonEnd(seasonOf(Date.now())) - 40 * 86400_000); // 지난달
    store.save({ ...p, coins: 0, rank: { season: last, points: 1520, games: 12, wins: 5, best: 1600 } });
    const a = new Client();
    const w = await a.hello(token);
    const msg = await a.wait('season');
    expect(msg.ended).toMatchObject({ season: last, tier: 'diamond', reward: 400 });
    expect(w.profile.coins).toBe(400);
    expect(w.profile.rank).toMatchObject({ season: seasonOf(Date.now()), points: 1260, games: 0 });
    expect(store.byId(p.id)?.seasons).toHaveLength(1);
    a.close();
    // 다시 들어오면 또 주지 않는다
    const b = new Client();
    const w2 = await b.hello(token);
    expect(w2.profile.coins).toBe(400);
    await new Promise((r) => setTimeout(r, 100));
    expect(b.msgs.some((m) => m.t === 'season')).toBe(false);
    b.close();
  });

  it('shows this season points in the plaza and friend lists', async () => {
    const [token, p] = store.create(1);
    store.save({ ...p, rank: { season: seasonOf(Date.now()), points: 1234, games: 2, wins: 1, best: 1234 } });
    const a = new Client();
    await a.hello(token);
    const b = new Client();
    await b.hello();
    b.send({ t: 'plaza', open: true });
    const plaza = await b.wait('plaza', (m) => m.users.some((u) => u.uid === publicId(p.id)));
    expect(plaza.users.find((u) => u.uid === publicId(p.id))?.points).toBe(1234);
    expect(plaza.users.filter((u) => u.uid !== publicId(p.id)).every((u) => u.points === undefined || u.points >= 0)).toBe(true);
    a.close();
    b.close();
  });
});
