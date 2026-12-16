import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer } from 'ws';
import { GameServer } from '../server/game-server.ts';
import { MemoryStore } from '../server/store.ts';
import { Client as WsClient } from './helpers/ws-client.ts';

/** 시험용 서버: slow 는 사람 차례를 오래 기다리고(판이 멈춰 있게), fast 는 바로바로 대신 둔다(판이 금방 끝난다) */
let slowHttp: Server;
let fastHttp: Server;
let slow: GameServer;
let fast: GameServer;
let slowUrl = '';
let fastUrl = '';

async function listen(game: GameServer): Promise<[Server, string]> {
  const http = createServer();
  game.attach(new WebSocketServer({ server: http, path: '/ws' }));
  await new Promise<void>((r) => http.listen(0, r));
  return [http, `ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws`];
}

beforeAll(async () => {
  slow = new GameServer({ store: new MemoryStore(), animScale: 0, botThinkMs: 0, turnSeconds: 30, battleSeconds: 30, queueSeconds: 30, plazaMs: 50 });
  fast = new GameServer({ store: new MemoryStore(), animScale: 0, botThinkMs: 0, turnSeconds: 0.05, battleSeconds: 0.05, queueSeconds: 0.2, plazaMs: 50 });
  [slowHttp, slowUrl] = await listen(slow);
  [fastHttp, fastUrl] = await listen(fast);
});
afterAll(() => { slow.close(); fast.close(); slowHttp.close(); fastHttp.close(); });

/** a 와 b 가 방을 만들어 친선전을 시작한다 */
async function roomMatch(a: WsClient, b: WsClient) {
  a.send({ t: 'createRoom' });
  const room = await a.wait('room');
  b.send({ t: 'joinRoom', code: room.code });
  await a.wait('room', (m) => m.members.length === 2);
  a.send({ t: 'startRoom' });
  const [sa] = await Promise.all([a.wait('start'), b.wait('start')]);
  return sa;
}

describe('watching a match', () => {
  it('a watcher sees the match with every hand hidden, cannot play, and players see the count', async () => {
    const a = new WsClient(slowUrl);
    const b = new WsClient(slowUrl);
    const c = new WsClient(slowUrl);
    const wa = await a.hello();
    await b.hello();
    await c.hello();
    const sa = await roomMatch(a, b);
    c.send({ t: 'watch', uid: wa.uid });
    const sc = await c.wait('start');
    expect(sc).toMatchObject({ matchId: sa.matchId, seat: -1, watch: true, watchers: 1, practice: false });
    expect(sc.state.players.every((p) => p.hand.every((x) => x === null))).toBe(true);
    expect(sc.seats.map((x) => x.name)).toEqual(sa.seats.map((x) => x.name));
    expect((await a.wait('watchers')).n).toBe(1);
    expect((await b.wait('watchers')).n).toBe(1);
    // 관전하는 사람은 둘 수도, 판 채팅을 할 수도 없다
    c.send({ t: 'act', a: { t: 'roll' } });
    expect((await c.wait('error')).message).toMatch(/진행 중인 판/);
    await new Promise((r) => setTimeout(r, 1100));
    c.send({ t: 'chat', ch: 'match', text: '안녕' });
    expect((await c.wait('error')).message).toMatch(/진행 중인 판/);
    // 판 사람이 굴리면 관전하는 사람도 같은 일을 받는다(카드 종류는 가린 채)
    const turn = sa.state.turn;
    const mover = sa.seat === turn ? a : b;
    mover.send({ t: 'act', a: { t: 'roll' } });
    const ev = await c.wait('events');
    expect(ev.events.length).toBeGreaterThan(0);
    expect(ev.state.players.every((p) => p.hand.every((x) => x === null))).toBe(true);
    for (const e of ev.events) if (e.e === 'draw') expect(e.item).toBeUndefined();
    // 이모트도 보인다
    a.send({ t: 'emote', id: 'hi' });
    expect(await c.wait('emote')).toMatchObject({ seat: sa.seat, id: 'hi' });
    // 관전 그만두기
    c.send({ t: 'unwatch' });
    await c.wait('left');
    expect((await a.wait('watchers')).n).toBe(0);
    for (const x of [a, b, c]) x.close();
  }, 15000);

  it('lists live matches in the plaza, refuses practice, and shows the watcher state', async () => {
    const a = new WsClient(slowUrl);
    const b = new WsClient(slowUrl);
    const p = new WsClient(slowUrl);
    const c = new WsClient(slowUrl);
    const wa = await a.hello();
    await b.hello();
    const wp = await p.hello();
    const wc = await c.hello();
    const sa = await roomMatch(a, b);
    p.send({ t: 'practice' });
    await p.wait('start');
    c.send({ t: 'plaza', open: true });
    const pz = await c.wait('plaza', (m) => !!m.matches?.some((x) => x.id === sa.matchId));
    const live = pz.matches!.find((x) => x.id === sa.matchId)!;
    expect(live).toMatchObject({ kind: 'room', mode: 'solo', watchers: 0 });
    expect(live.players.map((x) => x.name)).toEqual(sa.seats.map((x) => x.name));
    expect(pz.matches!.every((x) => x.kind !== 'practice')).toBe(true);
    c.send({ t: 'watch', uid: wp.uid });
    expect((await c.wait('error')).message).toMatch(/연습 판/);
    c.send({ t: 'watch', uid: 'nobody' });
    expect((await c.wait('error')).message).toMatch(/하고 있는 판이 없어요/);
    // 목록의 판 번호로 관전
    c.send({ t: 'plaza', open: false });
    c.send({ t: 'watch', match: sa.matchId });
    await c.wait('start', (m) => m.watch === true);
    const d = new WsClient(slowUrl);
    await d.hello();
    d.send({ t: 'plaza', open: true });
    const pz2 = await d.wait('plaza', (m) => m.users.some((u) => u.uid === wc.uid && u.state === 'watch'));
    expect(pz2.matches!.find((x) => x.id === sa.matchId)?.watchers).toBe(1);
    // 관전하는 사람은 방으로 부를 수 없다
    d.send({ t: 'createRoom' });
    await d.wait('room');
    d.send({ t: 'invite', uid: wc.uid });
    expect((await d.wait('error')).message).toMatch(/관전/);
    // 관전하던 연결이 끊기면 관전 수가 준다
    c.close();
    expect((await a.wait('watchers', (m) => m.n === 0)).n).toBe(0);
    expect(wa.uid).toBeTruthy();
    for (const x of [a, b, p, d]) x.close();
  });

  it('a watcher gets the final ranking when the match ends', async () => {
    const a = new WsClient(fastUrl);
    const b = new WsClient(fastUrl);
    const c = new WsClient(fastUrl);
    const wa = await a.hello();
    await b.hello();
    await c.hello();
    await roomMatch(a, b);
    c.send({ t: 'watch', uid: wa.uid });
    await c.wait('start');
    const [end, res] = await Promise.all([c.wait('watchEnd', () => true, 30000), a.wait('result', () => true, 30000)]);
    expect(end.ranking).toEqual(res.ranking);
    // 끝난 뒤에는 관전 중이 아니다: 다시 관전하려 하면 판이 없다
    c.send({ t: 'watch', uid: wa.uid });
    expect((await c.wait('error')).message).toMatch(/하고 있는 판이 없어요/);
    for (const x of [a, b, c]) x.close();
  }, 35000);
});
