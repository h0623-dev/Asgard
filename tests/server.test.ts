import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket, { WebSocketServer } from 'ws';
import { GameServer } from '../server/game-server.ts';
import { MemoryStore, SqliteStore, backupDatabase } from '../server/store.ts';
import { PROTOCOL_VERSION, type ClientMsg, type ServerMsg } from '../src/shared/protocol.ts';
import { waitingSeats } from '../src/shared/rules.ts';

let http: Server;
let game: GameServer;
let url = '';

class Client {
  msgs: ServerMsg[] = [];
  private waiters: { pred: (m: ServerMsg) => boolean; resolve: (m: ServerMsg) => void }[] = [];
  ws: WebSocket;
  private opened: Promise<void>;
  constructor() {
    this.ws = new WebSocket(url);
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
  async hello(token?: string) {
    await this.open();
    this.send({ t: 'hello', v: PROTOCOL_VERSION, token });
    return this.wait('welcome');
  }
  close() { this.ws.close(); }
}

beforeAll(async () => {
  game = new GameServer({ store: new MemoryStore(), animScale: 0, botThinkMs: 0, turnSeconds: 0.05, battleSeconds: 0.05, queueSeconds: 0.3 });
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
    const lv = await a.wait('profile');
    expect(lv.profile.chars.dao).toBe(2);
    a.send({ t: 'summon' });
    const s = await a.wait('profile', (m) => !!m.summoned);
    expect(s.summoned!.id).toBeTruthy();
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
    // 내 차례가 올 때까지 기다린 뒤 굴린다(그사이 봇이 덤비면 전투 준비는 바로 넘긴다)
    let st = start.state;
    while (!(st.turn === start.seat && st.phase === 'act')) {
      if (st.phase === 'battle' && st.battle && waitingSeats(st).includes(start.seat)) a.send({ t: 'act', a: { t: 'battle', pick: { k: 'none' } } });
      st = (await a.wait('events')).state;
    }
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
    const rb = await b.wait('room', (m) => m.seats.length === 2);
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
    const dir = mkdtempSync(join(tmpdir(), 'bnb-db-'));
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
