import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket, { WebSocketServer } from 'ws';
import { GameServer } from '../server/game-server.ts';
import { readRelease, watchRelease } from '../server/release.ts';
import { SqliteStore, backupDatabase } from '../server/sqlite.ts';
import { MemoryStore } from '../server/store.ts';
import { BOARD_IDS } from '../src/shared/data.ts';
import { PROTOCOL_VERSION, type ClientMsg, type ServerMsg } from '../src/shared/protocol.ts';

let http: Server;
let game: GameServer;
let url = '';

class Client {
  msgs: ServerMsg[] = [];
  private waiters: { pred: (m: ServerMsg) => boolean; resolve: (m: ServerMsg) => void }[] = [];
  ws: WebSocket;
  private opened: Promise<void>;
  constructor(at = url) {
    this.ws = new WebSocket(at);
    this.opened = new Promise<void>((r) => this.ws.once('open', () => r()));
    this.ws.on('message', (d) => {
      const m = JSON.parse(String(d)) as ServerMsg;
      this.msgs.push(m);
      this.waiters = this.waiters.filter((w) => { if (w.pred(m)) { w.resolve(m); return false; } return true; });
    });
  }
  open() { return this.opened; }
  send(m: ClientMsg | Record<string, unknown>) { this.ws.send(JSON.stringify(m)); }
  /** 앞으로 올(또는 이미 온) 메시지 중 조건에 맞는 것 */
  wait<T extends ServerMsg['t']>(t: T, pred: (m: Extract<ServerMsg, { t: T }>) => boolean = () => true, ms = 8000): Promise<Extract<ServerMsg, { t: T }>> {
    const p = (m: ServerMsg) => m.t === t && pred(m as Extract<ServerMsg, { t: T }>);
    const hit = this.msgs.find(p);
    if (hit) { this.msgs.splice(this.msgs.indexOf(hit), 1); return Promise.resolve(hit as Extract<ServerMsg, { t: T }>); }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${t}`)), ms);
      this.waiters.push({ pred: p, resolve: (m) => { clearTimeout(timer); this.msgs.splice(this.msgs.indexOf(m), 1); resolve(m as Extract<ServerMsg, { t: T }>); } });
    });
  }
  async hello(token?: string, build = 'test-build') {
    await this.open();
    this.send({ t: 'hello', v: PROTOCOL_VERSION, token, build });
    return this.wait('welcome');
  }
  closed() { return new Promise<void>((r) => (this.ws.readyState === WebSocket.CLOSED ? r() : this.ws.once('close', () => r()))); }
  close() { this.ws.close(); }
}

beforeAll(async () => {
  game = new GameServer({ store: new MemoryStore(), animScale: 0, botThinkMs: 0, turnSeconds: 0.05, queueSeconds: 0.3 });
  http = createServer();
  const wss = new WebSocketServer({ server: http, path: '/ws' });
  game.attach(wss);
  await new Promise<void>((r) => http.listen(0, r));
  url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws`;
});
afterAll(() => { game.close(); http.close(); });

describe('game server', () => {
  it('creates a guest account and finds it again by token', async () => {
    const a = new Client();
    const w = await a.hello();
    expect(w.token.length).toBeGreaterThan(20);
    expect(w.profile.team).toHaveLength(3);
    a.close();
    const b = new Client();
    const w2 = await b.hello(w.token);
    expect(w2.profile.id).toBe(w.profile.id);
    b.close();
  });

  it('rejects old app versions and bad messages', async () => {
    const a = new Client();
    await a.open();
    a.send({ t: 'hello', v: 999 });
    expect((await a.wait('error')).message).toMatch(/점검/);
    a.send({ t: 'hello', v: 1 });
    expect((await a.wait('error')).message).toMatch(/업데이트/);
    a.ws.send('not json');
    await a.wait('error');
    a.send({ t: 'quick' });
    expect((await a.wait('error')).message).toMatch(/hello/);
    a.close();
  });

  it('changes the profile through the server only', async () => {
    const a = new Client();
    await a.hello();
    a.send({ t: 'setTeam', team: ['dao', 'dao', 'bazzi'] });
    await a.wait('error');
    a.send({ t: 'rename', name: '배찌짱' });
    expect((await a.wait('profile')).profile.name).toBe('배찌짱');
    a.send({ t: 'levelUp', id: 'dao' });
    expect((await a.wait('error')).message).toBe('조각이 부족합니다'); // 레벨업은 조각으로
    a.send({ t: 'summon' });
    const s = await a.wait('profile', (m) => !!m.summoned);
    expect(s.summoned!.id).toBeTruthy();
    // 반짝 조각 상점: 반짝 조각이 없으면 살 수 없다
    a.send({ t: 'sparkBuy', item: 'summon' });
    expect((await a.wait('error')).message).toBe('반짝 조각이 부족합니다');
    a.send({ t: 'sparkBuy', item: 'shard', char: 'dao', n: 1 });
    expect((await a.wait('error')).message).toBe('반짝 조각이 부족합니다');
    a.close();
  });

  it('plays a practice match against bots to the end and pays half coins', async () => {
    const a = new Client();
    const w = await a.hello();
    a.send({ t: 'practice' });
    const start = await a.wait('start');
    expect(start.practice).toBe(true);
    expect(start.seats.filter((s) => s.bot)).toHaveLength(3);
    expect(start.state.players[start.seat].hand).toBeDefined();
    const res = await a.wait('result', () => true, 20000);
    expect(res.place).toBeGreaterThanOrEqual(1);
    expect(res.profile.coins).toBe(w.profile.coins + res.coins);
    expect(res.profile.stats.games).toBe(1);
    a.close();
  }, 25000);

  it('story: opens stages in order, pays first-clear and replay coins, keeps the best stars', async () => {
    const a = new Client();
    const w = await a.hello();
    expect(w.profile.story).toEqual({ stars: {}, boxes: [] });
    a.send({ t: 'story', stage: '1-2' });
    expect((await a.wait('error')).message).toContain('앞 단계');
    a.send({ t: 'story', stage: 'nope' });
    expect((await a.wait('error')).message).toContain('없는 단계');
    a.send({ t: 'storyBox', n: 5 });
    expect((await a.wait('error')).message).toContain('별을 5개');
    let coins = w.profile.coins;
    let clears = 0;
    for (let i = 0; i < 8 && clears < 2; i++) {
      a.send({ t: 'story', stage: '1-1' });
      const start = await a.wait('start');
      expect(start.seats).toHaveLength(1);
      expect(start.state.story?.stage).toBe('1-1');
      expect(start.state.story?.mons.length).toBe(3);
      const res = await a.wait('result', () => true, 20000);
      const out = res.story!;
      expect(out.stage).toBe('1-1');
      expect(res.profile.coins).toBe(coins + out.coins);
      coins = res.profile.coins;
      if (out.stars[0]) {
        clears++;
        expect(out.first).toBe(clears === 1);
        expect(out.coins).toBe(clears === 1 ? 200 : 30);
        expect(res.profile.story.stars['1-1']).toBe(out.best);
        expect(out.best).toBeGreaterThanOrEqual(out.stars.filter(Boolean).length);
      } else expect(out.coins).toBe(0);
    }
    expect(clears).toBe(2);
    // 1-1 을 깼으니 1-2 가 열린다. 나가면 바로 끝나고 다시 시작할 수 있다
    a.send({ t: 'story', stage: '1-2' });
    expect((await a.wait('start')).state.story?.stage).toBe('1-2');
    a.send({ t: 'leave' });
    await a.wait('left');
    a.send({ t: 'story', stage: '1-2' });
    expect((await a.wait('start')).state.story?.stage).toBe('1-2');
    a.close();
  }, 60000);

  it('story chapter 2: opens after the chapter 1 boss and plays on the forest board', async () => {
    const store = new MemoryStore();
    const [token, p] = store.create(Date.now());
    store.save({ ...p, story: { stars: { '1-1': 3, '1-2': 3, '1-3': 3, '1-4': 3 }, boxes: [] } });
    const srv = new GameServer({ store, animScale: 0, botThinkMs: 0, turnSeconds: 0.05, queueSeconds: 0.3 });
    const h = createServer();
    srv.attach(new WebSocketServer({ server: h, path: '/ws' }));
    await new Promise<void>((r) => h.listen(0, r));
    const at = `ws://127.0.0.1:${(h.address() as AddressInfo).port}/ws`;
    const a = new Client(at);
    await a.hello(token);
    a.send({ t: 'story', stage: '2-1' });
    expect((await a.wait('error')).message).toContain('앞 단계');
    a.close();
    store.save({ ...store.byId(p.id)!, story: { stars: { '1-1': 3, '1-2': 3, '1-3': 3, '1-4': 3, '1-5': 1 }, boxes: [] } });
    const b = new Client(at);
    await b.hello(token);
    b.send({ t: 'story', stage: '2-5' });
    expect((await b.wait('error')).message).toContain('앞 단계');
    b.send({ t: 'story', stage: '2-1' });
    const start = await b.wait('start');
    expect(start.state.board).toBe('forest');
    expect(start.state.story?.stage).toBe('2-1');
    b.send({ t: 'leave' });
    await b.wait('left');
    b.close();
    srv.close();
    h.close();
  }, 20000);

  it('starts a rank match at once when the player stops waiting (quickNow)', async () => {
    const slow = new GameServer({ store: new MemoryStore(), animScale: 0, botThinkMs: 0, turnSeconds: 5, queueSeconds: 30 });
    const h = createServer();
    slow.attach(new WebSocketServer({ server: h, path: '/ws' }));
    await new Promise<void>((r) => h.listen(0, r));
    const prev = url;
    url = `ws://127.0.0.1:${(h.address() as AddressInfo).port}/ws`;
    const a = new Client();
    await a.hello();
    url = prev;
    a.send({ t: 'quickNow' }); // 줄에 없으면 아무 일도 없다
    a.send({ t: 'quick' });
    const q = await a.wait('queue');
    expect(q.seconds).toBeGreaterThan(20);
    a.send({ t: 'quickNow' });
    const start = await a.wait('start', () => true, 2000);
    expect(start.seats.filter((x) => x.bot)).toHaveLength(3);
    a.close();
    slow.close();
    h.close();
  });

  it('lets a human roll on their own turn', async () => {
    const slow = new GameServer({ store: new MemoryStore(), animScale: 0, botThinkMs: 0, turnSeconds: 5, queueSeconds: 1 });
    const h = createServer();
    slow.attach(new WebSocketServer({ server: h, path: '/ws' }));
    await new Promise<void>((r) => h.listen(0, r));
    const prev = url;
    url = `ws://127.0.0.1:${(h.address() as AddressInfo).port}/ws`;
    const a = new Client();
    await a.hello();
    url = prev;
    a.send({ t: 'practice' });
    const start = await a.wait('start');
    // 내 차례가 올 때까지 기다린 뒤 굴린다(전투는 기다리지 않고 바로 끝난다)
    let st = start.state;
    while (!(st.turn === start.seat && st.phase === 'act')) st = (await a.wait('events')).state;
    a.send({ t: 'act', a: { t: 'roll' } });
    const ev = await a.wait('events', (m) => m.events.some((e) => e.e === 'roll' && e.seat === start.seat));
    expect(ev.events[0].e).toBe('roll');
    a.send({ t: 'leave' });
    await a.wait('left');
    a.close();
    slow.close();
    h.close();
  }, 15000);

  it('quick match fills empty seats with bots and hides other hands', async () => {
    const a = new Client();
    const b = new Client();
    await a.hello();
    await b.hello();
    a.send({ t: 'quick' });
    b.send({ t: 'quick' });
    await a.wait('queue');
    const [sa, sb] = await Promise.all([a.wait('start'), b.wait('start')]);
    expect(sa.matchId).toBe(sb.matchId);
    expect(sa.seat).not.toBe(sb.seat);
    expect(sa.seats.filter((s) => s.bot)).toHaveLength(2);
    const other = sa.state.players[sb.seat];
    expect(other.hand.every((h) => h === null)).toBe(true);
    await Promise.all([a.wait('result', () => true, 20000), b.wait('result', () => true, 20000)]);
    a.close(); b.close();
  }, 25000);

  it('rooms: friends join by code and only the host can start', async () => {
    const a = new Client();
    const b = new Client();
    await a.hello();
    await b.hello();
    a.send({ t: 'createRoom' });
    const room = await a.wait('room');
    expect(room.code).toMatch(/^[A-Z2-9]{4}$/);
    expect(room.host).toBe(true);
    b.send({ t: 'joinRoom', code: room.code.toLowerCase() });
    const rb = await b.wait('room', (m) => m.members.length === 2);
    expect(rb.host).toBe(false);
    b.send({ t: 'startRoom' });
    expect((await b.wait('error')).message).toMatch(/방장/);
    a.send({ t: 'startRoom' });
    const [sa, sb] = await Promise.all([a.wait('start'), b.wait('start')]);
    expect(sa.matchId).toBe(sb.matchId);
    a.send({ t: 'leave' });
    b.send({ t: 'leave' });
    a.close(); b.close();
  }, 15000);

  it('team quick match: 2:2 queue starts a 4-seat team game on some board', async () => {
    const a = new Client();
    const b = new Client();
    await a.hello();
    await b.hello();
    a.send({ t: 'quick', mode: 'duo' });
    b.send({ t: 'quick', mode: 'duo' });
    const q = await a.wait('queue');
    expect(q).toMatchObject({ mode: 'duo', need: 4 });
    const [sa, sb] = await Promise.all([a.wait('start'), b.wait('start')]);
    expect(sa.matchId).toBe(sb.matchId);
    expect(sa.state.mode).toBe('duo');
    expect(sa.seats).toHaveLength(4);
    expect(sa.state.players.map((p) => p.side)).toEqual([0, 1, 0, 1]);
    expect(BOARD_IDS).toContain(sa.state.board);
    const [ra, rb] = await Promise.all([a.wait('result', () => true, 20000), b.wait('result', () => true, 20000)]);
    expect([1, 2]).toContain(ra.place);
    const sameSide = sa.state.players[sa.seat].side === sa.state.players[sb.seat].side;
    if (sameSide) expect(ra.place).toBe(rb.place);
    else expect(ra.place + rb.place).toBe(3);
    a.close(); b.close();
  }, 25000);

  it('3:3 practice fills five bots on the chosen board', async () => {
    const a = new Client();
    await a.hello();
    a.send({ t: 'practice', mode: 'trio', board: 'pirate' });
    const start = await a.wait('start');
    expect(start.state.mode).toBe('trio');
    expect(start.state.board).toBe('pirate');
    expect(start.seats.filter((s) => s.bot)).toHaveLength(5);
    a.send({ t: 'leave' });
    await a.wait('left');
    a.close();
  }, 15000);

  it('rooms: the host picks mode and board, players pick sides, and seats follow the sides', async () => {
    const a = new Client();
    const b = new Client();
    const c = new Client();
    await Promise.all([a.hello(), b.hello(), c.hello()]);
    a.send({ t: 'createRoom', mode: 'trio' });
    const room = await a.wait('room');
    expect(room.mode).toBe('trio');
    b.send({ t: 'joinRoom', code: room.code });
    c.send({ t: 'joinRoom', code: room.code });
    const r3 = await a.wait('room', (m) => m.members.length === 3);
    expect(r3.members.map((m) => m.side)).toEqual([0, 1, 0]);
    // 방장이 아니면 바꿀 수 없다
    b.send({ t: 'roomSet', board: 'ice' });
    expect((await b.wait('error')).message).toMatch(/방장/);
    a.send({ t: 'roomSet', board: 'factory' });
    expect((await a.wait('room', (m) => m.board === 'factory')).board).toBe('factory');
    // c 가 파랑 편으로(파랑 1명 → 2명)
    c.send({ t: 'roomSide' });
    const r4 = await c.wait('room', (m) => m.members[2].side === 1);
    expect(r4.members.map((m) => m.side)).toEqual([0, 1, 1]);
    a.send({ t: 'startRoom' });
    const [sa, sb, sc] = await Promise.all([a.wait('start'), b.wait('start'), c.wait('start')]);
    expect(sa.state.board).toBe('factory');
    expect(sa.state.players[sa.seat].side).toBe(0);
    expect(sb.state.players[sb.seat].side).toBe(1);
    expect(sc.state.players[sc.seat].side).toBe(1);
    for (const x of [a, b, c]) x.send({ t: 'leave' });
    await Promise.all([a.wait('left'), b.wait('left'), c.wait('left')]);
    a.close(); b.close(); c.close();
  }, 15000);

  it('rooms: a full team mode refuses another member and a smaller mode', async () => {
    const xs = Array.from({ length: 5 }, () => new Client());
    await Promise.all(xs.map((x) => x.hello()));
    xs[0].send({ t: 'createRoom', mode: 'duo' });
    const room = await xs[0].wait('room');
    for (const x of xs.slice(1, 4)) x.send({ t: 'joinRoom', code: room.code });
    await xs[0].wait('room', (m) => m.members.length === 4);
    xs[4].send({ t: 'joinRoom', code: room.code });
    expect((await xs[4].wait('error')).message).toMatch(/가득/);
    xs[0].send({ t: 'roomSet', mode: 'trio' });
    const big = await xs[0].wait('room', (m) => m.mode === 'trio');
    expect(big.members.map((m) => m.side)).toEqual([0, 1, 0, 1]);
    xs[4].send({ t: 'joinRoom', code: room.code });
    await xs[4].wait('room');
    xs[0].send({ t: 'roomSet', mode: 'duo' });
    expect((await xs[0].wait('error')).message).toMatch(/4명까지/);
    for (const x of xs) x.close();
  }, 15000);

  it('1:1 duel quick match: two players race around the stadium and win or lose rank points', async () => {
    const a = new Client();
    const b = new Client();
    await a.hello();
    await b.hello();
    a.send({ t: 'quick', mode: 'duel' });
    b.send({ t: 'quick', mode: 'duel' });
    const [sa, sb] = await Promise.all([a.wait('start'), b.wait('start')]);
    expect(sa.matchId).toBe(sb.matchId);
    expect(sa.state.mode).toBe('duel');
    expect(sa.state.board).toBe('stadium');
    expect(sa.seats).toHaveLength(2);
    expect(sa.seats.every((x) => !x.bot)).toBe(true);
    expect(sa.state.flags).toHaveLength(4);
    expect(sa.state.players.map((p) => p.tile).sort((x, y) => x - y)).toEqual([0, 14]);
    const [ra, rb] = await Promise.all([a.wait('result', () => true, 30000), b.wait('result', () => true, 30000)]);
    expect(ra.place + rb.place).toBe(3);
    const [win, lose] = ra.place === 1 ? [ra, rb] : [rb, ra];
    expect(win.delta).toBe(16);
    expect(lose.delta).toBe(-12);
    expect(win.profile.recent[0]).toMatchObject({ mode: 'duel', board: 'stadium', place: 1, kind: 'rank' });
    expect(win.profile.stats.modes.duel).toEqual({ games: 1, wins: 1 });
    a.close(); b.close();
  }, 40000);

  it('1:1 duel: practice uses the stadium, and rooms keep boards that fit the mode', async () => {
    const a = new Client();
    await a.hello();
    a.send({ t: 'practice', mode: 'duel', board: 'village' });
    const start = await a.wait('start');
    expect(start.state.board).toBe('stadium');
    expect(start.seats.filter((s) => s.bot)).toHaveLength(1);
    a.send({ t: 'leave' });
    await a.wait('left');
    a.send({ t: 'practice', mode: 'solo', board: 'stadium' });
    const solo = await a.wait('start');
    expect(solo.state.board).not.toBe('stadium');
    a.send({ t: 'leave' });
    await a.wait('left');

    const xs = [a, new Client(), new Client()];
    await Promise.all(xs.slice(1).map((x) => x.hello()));
    a.send({ t: 'createRoom', mode: 'solo' });
    const room = await a.wait('room');
    a.send({ t: 'roomSet', board: 'pirate' });
    await a.wait('room', (m) => m.board === 'pirate');
    // 1:1 대결로 바꾸면 못 쓰는 판은 무작위로, 고리 판이 아닌 판은 고를 수 없다
    a.send({ t: 'roomSet', mode: 'duel' });
    expect(await a.wait('room', (m) => m.mode === 'duel')).toMatchObject({ board: 'random' });
    a.send({ t: 'roomSet', board: 'village' });
    a.send({ t: 'roomSet', board: 'stadium' });
    expect((await a.wait('room', (m) => m.board !== 'random')).board).toBe('stadium');
    xs[1].send({ t: 'joinRoom', code: room.code });
    await a.wait('room', (m) => m.members.length === 2);
    xs[2].send({ t: 'joinRoom', code: room.code });
    expect((await xs[2].wait('error')).message).toMatch(/가득/);
    a.send({ t: 'startRoom' });
    const [s0, s1] = await Promise.all([a.wait('start'), xs[1].wait('start')]);
    expect(s0.state.mode).toBe('duel');
    expect(s1.state.board).toBe('stadium');
    for (const x of xs) x.close();
  }, 20000);

  it('returns a disconnected player to the same match seat', async () => {
    const slow = new GameServer({ store: new MemoryStore(), animScale: 0, botThinkMs: 50, turnSeconds: 5, queueSeconds: 1 });
    const h = createServer();
    slow.attach(new WebSocketServer({ server: h, path: '/ws' }));
    await new Promise<void>((r) => h.listen(0, r));
    const prev = url;
    url = `ws://127.0.0.1:${(h.address() as AddressInfo).port}/ws`;
    const a = new Client();
    const w = await a.hello();
    a.send({ t: 'practice' });
    const start = await a.wait('start');
    a.close();
    await new Promise((r) => setTimeout(r, 30));
    const b = new Client();
    await b.hello(w.token);
    url = prev;
    const again = await b.wait('start');
    expect(again.matchId).toBe(start.matchId);
    expect(again.seat).toBe(start.seat);
    b.send({ t: 'leave' });
    await b.wait('left');
    b.close();
    slow.close();
    h.close();
  }, 15000);
});

describe('account deletion', () => {
  it('deletes the profile so the old token no longer finds it', async () => {
    const a = new Client();
    const w = await a.hello();
    a.send({ t: 'rename', name: '지울계정' });
    await a.wait('profile');
    a.send({ t: 'deleteAccount' });
    await a.wait('deleted');
    a.send({ t: 'quick' });
    expect((await a.wait('error')).message).toContain('hello');
    a.close();
    const b = new Client();
    const again = await b.hello(w.token);
    expect(again.profile.id).not.toBe(w.profile.id);
    expect(again.token).not.toBe(w.token);
    b.close();
  });

  it('refuses while a match is running', async () => {
    const a = new Client();
    await a.hello();
    a.send({ t: 'practice' });
    await a.wait('start');
    a.send({ t: 'deleteAccount' });
    expect((await a.wait('error')).message).toContain('판이 끝난 뒤');
    a.send({ t: 'leave' });
    await a.wait('left');
    a.send({ t: 'deleteAccount' });
    await a.wait('deleted');
    a.close();
  });
});

describe('sqlite store', () => {
  it('saves and loads profiles by token and id', () => {
    const st = new SqliteStore(':memory:');
    const [token, p] = st.create(1);
    expect(st.byToken(token)?.id).toBe(p.id);
    st.save({ ...p, coins: 999 });
    expect(st.byId(p.id)?.coins).toBe(999);
    expect(st.byToken('nope')).toBeNull();
    st.close();
  });

  it('deletes accounts and purges ones unused since a cutoff', () => {
    const st = new SqliteStore(':memory:');
    const [t1, a] = st.create(1000);
    const [, b] = st.create(1000);
    const [, c] = st.create(1000);
    st.touch(b.id, 5000);
    st.delete(c.id);
    expect(st.byId(c.id)).toBeNull();
    expect(st.purge(3000)).toBe(1);
    expect(st.byToken(t1)).toBeNull();
    expect(st.byId(a.id)).toBeNull();
    expect(st.byId(b.id)?.id).toBe(b.id);
    st.close();
  });

  it('backs up a live database and keeps only the newest copies', () => {
    const dir = mkdtempSync(join(tmpdir(), 'balloon-marble-db-'));
    const file = join(dir, 'game.db');
    const st = new SqliteStore(file);
    const [, p] = st.create(1);
    st.save({ ...p, coins: 777 });
    const days = ['2026-12-14T04:00:00Z', '2026-12-15T04:00:00Z', '2026-12-16T04:00:00Z'];
    const made = days.map((d) => backupDatabase(file, join(dir, 'backups'), 2, new Date(d)));
    st.close();
    expect(made[2]).toMatch(/game-20261216-040000\.db$/);
    expect(readdirSync(join(dir, 'backups')).sort()).toEqual(['game-20261215-040000.db', 'game-20261216-040000.db']);
    const copy = new SqliteStore(made[2]);
    expect(copy.byId(p.id)?.coins).toBe(777);
    copy.close();
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('auto update (release)', () => {
  let rel: GameServer;
  let relHttp: Server;
  let relUrl = '';
  beforeAll(async () => {
    rel = new GameServer({ store: new MemoryStore() });
    relHttp = createServer();
    const wss = new WebSocketServer({ server: relHttp, path: '/ws' });
    rel.attach(wss);
    await new Promise<void>((r) => relHttp.listen(0, r));
    relUrl = `ws://127.0.0.1:${(relHttp.address() as AddressInfo).port}/ws`;
  });
  afterAll(() => { rel.close(); relHttp.close(); });

  it('asks running apps of another build to update and drops them', async () => {
    const old = new Client(relUrl);
    await old.hello(undefined, '0.2.0-aaaaaaaaaa');
    const fresh = new Client(relUrl);
    await fresh.hello(undefined, '0.2.0-bbbbbbbbbb');
    rel.setRelease('0.2.0-bbbbbbbbbb');
    await old.wait('update');
    await old.closed();
    expect(rel.stats().release).toBe('0.2.0-bbbbbbbbbb');
    // 같은 빌드는 그대로, 같은 값을 다시 알려도 아무 일 없음
    rel.setRelease('0.2.0-bbbbbbbbbb');
    fresh.send({ t: 'rename', name: '최신' });
    expect((await fresh.wait('profile')).profile.name).toBe('최신');
    expect(fresh.msgs.some((m) => m.t === 'update')).toBe(false);
    fresh.close();
  });

  it('asks new connections of another build (or none) to update', async () => {
    rel.setRelease('0.2.0-bbbbbbbbbb');
    const a = new Client(relUrl);
    await a.open();
    a.send({ t: 'hello', v: PROTOCOL_VERSION, build: '0.2.0-aaaaaaaaaa' });
    await a.wait('update');
    await a.closed();
    expect(a.msgs.some((m) => m.t === 'welcome')).toBe(false);
    const b = new Client(relUrl);
    await b.open();
    b.send({ t: 'hello', v: PROTOCOL_VERSION });
    await b.wait('update');
    const c = new Client(relUrl);
    expect((await c.hello(undefined, '0.2.0-bbbbbbbbbb')).profile.id).toBeTruthy();
    c.close();
    // 내보낸 묶음이 없으면 확인하지 않는다
    rel.setRelease(null);
    const d = new Client(relUrl);
    expect((await d.hello(undefined, 'anything')).profile.id).toBeTruthy();
    d.close();
  });

  it('reads latest.json and follows changes, keeping the last value while it is half written', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'balloon-marble-rel-'));
    const file = join(dir, 'latest.json');
    expect(readRelease(file)).toBeNull();
    writeFileSync(file, '{"version": "0.2.0-abc');
    expect(readRelease(file)).toBeUndefined();
    writeFileSync(file, JSON.stringify({ version: '0.2.0-abc', url: 'bundles/x.zip' }));
    expect(readRelease(file)).toBe('0.2.0-abc');
    const seen: (string | null)[] = [];
    const stop = watchRelease(file, (v) => seen.push(v), 20);
    writeFileSync(file, 'garbage');
    await new Promise((r) => setTimeout(r, 60));
    writeFileSync(file, JSON.stringify({ version: '0.2.1-def' }));
    await new Promise((r) => setTimeout(r, 60));
    rmSync(file);
    await new Promise((r) => setTimeout(r, 60));
    stop();
    expect(seen).toEqual(['0.2.0-abc', '0.2.1-def', null]);
    rmSync(dir, { recursive: true, force: true });
  });
});
