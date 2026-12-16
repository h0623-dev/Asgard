import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { WebSocketServer } from 'ws';
import { GameServer, publicId } from '../server/game-server.ts';
import { SqliteStore } from '../server/sqlite.ts';
import { MemoryStore, makeFriendCode, type ProfileStore } from '../server/store.ts';
import { FRIEND_CODE_CHARS, formatFriendCode, normalizeFriendCode } from '../src/shared/friends.ts';
import { newProfile } from '../src/shared/progression.ts';
import { Client as WsClient } from './helpers/ws-client.ts';

describe('friend codes', () => {
  it('are 8 characters without look-alike letters, and typing is forgiving', () => {
    const code = makeFriendCode('abc');
    expect(code).toHaveLength(8);
    for (const c of code) expect(FRIEND_CODE_CHARS).toContain(c);
    expect(makeFriendCode('abc')).toBe(code);
    expect(makeFriendCode('abd')).not.toBe(code);
    expect(normalizeFriendCode(` ${formatFriendCode(code).toLowerCase()} `)).toBe(code);
    expect(normalizeFriendCode('OOII-LL00')).toBe('00111100');
    expect(normalizeFriendCode('ABC')).toBe('');
    expect(normalizeFriendCode('ABCD-EFGU')).toBe(''); // U 는 쓰지 않는다
  });
});

const stores: [string, () => ProfileStore][] = [
  ['memory', () => new MemoryStore()],
  ['sqlite', () => new SqliteStore(':memory:')],
];
for (const [kind, make] of stores) {
  describe(`friend links (${kind} store)`, () => {
    it('requests, accepts, removes, and forgets links when an account goes', () => {
      const st = make();
      const [, a] = st.create(1);
      const [, b] = st.create(1);
      const [, c] = st.create(1);
      expect(st.byFriendCode(st.friendCode(b.id))?.id).toBe(b.id);
      expect(st.byFriendCode('ZZZZZZZZ')).toBeNull();
      st.requestFriend(a.id, b.id, 10);
      expect(st.friendLinks(a.id)).toEqual([{ other: b.id, rel: 'sent', at: 10 }]);
      expect(st.friendLinks(b.id)).toEqual([{ other: a.id, rel: 'got', at: 10 }]);
      st.makeFriends(b.id, a.id, 20);
      expect(st.friendLinks(a.id)).toEqual([{ other: b.id, rel: 'friend', at: 20 }]);
      st.requestFriend(c.id, a.id, 30);
      expect(st.friendLinks(a.id).map((l) => l.rel).sort()).toEqual(['friend', 'got']);
      st.unfriend(a.id, c.id);
      expect(st.friendLinks(c.id)).toEqual([]);
      st.delete(b.id);
      expect(st.friendLinks(a.id)).toEqual([]);
      st.makeFriends(a.id, c.id, 40);
      st.touch(a.id, 50);
      st.touch(c.id, 5);
      expect(st.purge(10)).toBe(1); // c 가 오래됨
      expect(st.friendLinks(a.id)).toEqual([]);
      st.close();
    });
  });
}

describe('friend codes in an older database', () => {
  it('fills codes for accounts made before friends existed', () => {
    const dir = mkdtempSync(join(tmpdir(), 'friends-'));
    try {
      const file = join(dir, 'game.db');
      const old = new DatabaseSync(file);
      old.exec(`CREATE TABLE profiles (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, data TEXT NOT NULL, updated_at INTEGER NOT NULL)`);
      old.prepare('INSERT INTO profiles (id, token_hash, data, updated_at) VALUES (?, ?, ?, ?)').run('old1', 'h1', JSON.stringify(newProfile('old1', '옛손님', 1)), 1);
      old.close();
      const st = new SqliteStore(file);
      expect(st.friendCode('old1')).toBe(makeFriendCode('old1'));
      expect(st.byFriendCode(makeFriendCode('old1'))?.name).toBe('옛손님');
      st.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

let http: Server;
let game: GameServer;
let store: MemoryStore;
let url = '';
class Client extends WsClient { constructor() { super(url); } }

beforeAll(async () => {
  store = new MemoryStore();
  game = new GameServer({ store, animScale: 0, botThinkMs: 0, turnSeconds: 30, battleSeconds: 30, queueSeconds: 30, plazaMs: 50 });
  http = createServer();
  game.attach(new WebSocketServer({ server: http, path: '/ws' }));
  await new Promise<void>((r) => http.listen(0, r));
  url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws`;
});
afterAll(() => { game.close(); http.close(); });

describe('friends server', () => {
  it('request by name → accept → see state and room → leave', async () => {
    const a = new Client();
    const b = new Client();
    const wa = await a.hello();
    const wb = await b.hello();
    const first = await a.wait('friends');
    expect(first).toEqual({ t: 'friends', code: makeFriendCode(wa.profile.id), list: [] });
    // a → b 신청
    a.send({ t: 'friendAdd', uid: wb.uid });
    expect((await a.wait('notice')).message).toContain(wb.profile.name);
    const sent = await a.wait('friends', (m) => m.list.length === 1);
    expect(sent.list[0]).toMatchObject({ uid: wb.uid, name: wb.profile.name, rel: 'sent', state: 'off' }); // 친구가 아니면 접속 여부를 알리지 않는다
    const note = await b.wait('friendNote');
    expect(note).toMatchObject({ kind: 'request', uid: wa.uid, name: wa.profile.name });
    const got = await b.wait('friends', (m) => m.list.length === 1);
    expect(got.list[0]).toMatchObject({ uid: wa.uid, rel: 'got', state: 'off' });
    // 같은 신청을 또 보내면
    await new Promise((r) => setTimeout(r, 1100));
    a.send({ t: 'friendAdd', uid: wb.uid });
    expect((await a.wait('error')).message).toMatch(/이미/);
    // 나에게는 안 됨
    await new Promise((r) => setTimeout(r, 1100));
    a.send({ t: 'friendAdd', code: makeFriendCode(wa.profile.id) });
    expect((await a.wait('error')).message).toMatch(/나에게는/);
    // b 수락 → 둘 다 친구, 접속 상태가 보인다
    b.send({ t: 'friendAccept', uid: wa.uid });
    expect((await b.wait('notice')).message).toContain('친구가 되었어요');
    expect(await a.wait('friendNote', (m) => m.kind === 'accepted')).toMatchObject({ uid: wb.uid });
    await a.wait('friends', (m) => m.list[0]?.rel === 'friend' && m.list[0].state === 'lobby');
    // b 가 방을 만들면 a 는 방 코드를 받아 들어갈 수 있다
    b.send({ t: 'createRoom' });
    const room = await b.wait('room');
    const inRoom = await a.wait('friends', (m) => m.list[0]?.state === 'room');
    expect(inRoom.list[0].room).toBe(room.code);
    a.send({ t: 'joinRoom', code: inRoom.list[0].room! });
    await a.wait('room', (m) => m.members.length === 2);
    // a 가 친구 끊기 → 둘 다 목록에서 빠진다(b 에게 따로 알리지 않음)
    a.send({ t: 'friendRemove', uid: wb.uid });
    await a.wait('friends', (m) => m.list.length === 0);
    await b.wait('friends', (m) => m.list.length === 0);
    expect(b.msgs.some((m) => m.t === 'friendNote' && m.kind !== 'request')).toBe(false);
    a.close();
    b.close();
  });

  it('request by friend code, decline, and no quick re-request', async () => {
    const a = new Client();
    const c = new Client();
    const wa = await a.hello();
    await c.hello();
    c.send({ t: 'friendAdd', code: formatFriendCode(makeFriendCode(wa.profile.id)).toLowerCase() });
    await a.wait('friendNote', (m) => m.kind === 'request');
    const got = await a.wait('friends', (m) => m.list.length === 1);
    a.send({ t: 'friendRemove', uid: got.list[0].uid }); // 거절
    await c.wait('friends', (m) => m.list.length === 0);
    await new Promise((r) => setTimeout(r, 1100));
    c.send({ t: 'friendAdd', code: makeFriendCode(wa.profile.id) });
    expect((await c.wait('error')).message).toMatch(/조금 뒤에/);
    await new Promise((r) => setTimeout(r, 1100));
    c.send({ t: 'friendAdd', code: 'ZZZZ-ZZZZ' });
    expect((await c.wait('error')).message).toMatch(/찾을 수 없/);
    a.close();
    c.close();
  });

  it('a request both ways makes friends at once', async () => {
    const a = new Client();
    const b = new Client();
    const wa = await a.hello();
    const wb = await b.hello();
    a.send({ t: 'friendAdd', uid: wb.uid });
    await b.wait('friendNote', (m) => m.kind === 'request');
    b.send({ t: 'friendAdd', uid: wa.uid });
    await a.wait('friends', (m) => m.list[0]?.rel === 'friend');
    await b.wait('friends', (m) => m.list[0]?.rel === 'friend');
    a.close();
    b.close();
  });

  it('tells friends when someone comes online, but not after a short drop', async () => {
    const a = new Client();
    const wa = await a.hello();
    const [token, e] = store.create(Date.now());
    store.makeFriends(wa.profile.id, e.id, Date.now());
    const x = new Client();
    await x.hello(token);
    expect(await a.wait('friendNote', (m) => m.kind === 'online')).toMatchObject({ uid: publicId(e.id), name: e.name });
    x.close();
    await new Promise((r) => setTimeout(r, 100));
    a.drain();
    const y = new Client();
    await y.hello(token);
    await new Promise((r) => setTimeout(r, 300));
    expect(a.msgs.some((m) => m.t === 'friendNote' && m.kind === 'online')).toBe(false);
    y.close();
    a.close();
  });

  it('deleting an account takes it off friends lists', async () => {
    const a = new Client();
    const b = new Client();
    const wa = await a.hello();
    const wb = await b.hello();
    a.send({ t: 'friendAdd', uid: wb.uid });
    await b.wait('friendNote');
    b.send({ t: 'friendAccept', uid: wa.uid });
    await a.wait('friends', (m) => m.list[0]?.rel === 'friend');
    b.send({ t: 'deleteAccount' });
    await b.wait('deleted');
    await a.wait('friends', (m) => m.list.length === 0);
    expect(store.friendLinks(wa.profile.id)).toEqual([]);
    a.close();
    b.close();
  });
});
