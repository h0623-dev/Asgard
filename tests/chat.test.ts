import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import WebSocket, { WebSocketServer } from 'ws';
import { GameServer, publicId } from '../server/game-server.ts';
import { MemoryStore } from '../server/store.ts';
import { CHAT_MAX, cleanChat, hasBadWord } from '../src/shared/chat.ts';
import { PLAZA_HISTORY, PROTOCOL_VERSION, type ClientMsg, type ServerMsg } from '../src/shared/protocol.ts';

describe('chat filter', () => {
  it('masks bad words even with spaces, symbols or digits in between', () => {
    expect(cleanChat('시발 뭐야')).toBe('** 뭐야');
    expect(cleanChat('시 발')).toBe('* *');
    expect(cleanChat('시.발 놀자')).toBe('*** 놀자');
    expect(cleanChat('시1발')).toBe('***');
    expect(cleanChat('ㅅㅂ')).toBe('**');
    expect(cleanChat('이 개새끼야')).toBe('이 ***야');
    expect(cleanChat('FUCK you')).toBe('**** you');
    expect(cleanChat('병신같이')).toBe('**같이');
  });

  it('leaves ordinary words alone', () => {
    for (const t of ['안녕하세요', '보지 마세요', '자지 마', '걸레로 닦자', '껌을 씹다', '한 판 더 하자!', 'gg wp', '다오 최고 123']) {
      expect(cleanChat(t)).toBe(t);
      expect(hasBadWord(t)).toBe(false);
    }
  });

  it('hides links and phone numbers', () => {
    expect(cleanChat('여기 와 https://bad.example/x 빨리')).toBe(`여기 와 ${'*'.repeat('https://bad.example/x'.length)} 빨리`);
    expect(cleanChat('www.spam.kr')).not.toMatch(/spam/);
    expect(cleanChat('spam.com 가자')).toBe('******** 가자');
    expect(cleanChat('010-1234-5678 연락')).toBe('************* 연락');
  });

  it('trims, removes line breaks and control characters, and cuts long text', () => {
    expect(cleanChat('  안녕\n\n하세요\t ')).toBe('안녕 하세요');
    expect(cleanChat('   ')).toBe('');
    expect([...cleanChat('가'.repeat(200))]).toHaveLength(CHAT_MAX);
    expect(cleanChat('😀😀')).toBe('😀😀');
  });

  it('checks names', () => {
    expect(hasBadWord('시발맨')).toBe(true);
    expect(hasBadWord('다오최고')).toBe(false);
  });
});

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
  send(m: ClientMsg | Record<string, unknown>) { this.ws.send(JSON.stringify(m)); }
  wait<T extends ServerMsg['t']>(t: T, pred: (m: Extract<ServerMsg, { t: T }>) => boolean = () => true, ms = 6000): Promise<Extract<ServerMsg, { t: T }>> {
    const p = (m: ServerMsg) => m.t === t && pred(m as Extract<ServerMsg, { t: T }>);
    const hit = this.msgs.find(p);
    if (hit) { this.msgs.splice(this.msgs.indexOf(hit), 1); return Promise.resolve(hit as Extract<ServerMsg, { t: T }>); }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${t}`)), ms);
      this.waiters.push({ pred: p, resolve: (m) => { clearTimeout(timer); this.msgs.splice(this.msgs.indexOf(m), 1); resolve(m as Extract<ServerMsg, { t: T }>); } });
    });
  }
  /** 채팅 줄 기다리기 */
  line(pred: (l: Extract<ServerMsg, { t: 'chat' }>['line']) => boolean) {
    return this.wait('chat', (m) => pred(m.line)).then((m) => m.line);
  }
  async hello() {
    await this.opened;
    this.send({ t: 'hello', v: PROTOCOL_VERSION, build: 'test' });
    return this.wait('welcome');
  }
  close() { this.ws.close(); }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  // 사람 차례가 길어야 판 도중에 채팅을 시험할 수 있다
  game = new GameServer({ store: new MemoryStore(), animScale: 0, botThinkMs: 0, turnSeconds: 30, battleSeconds: 30, queueSeconds: 30, plazaMs: 50 });
  http = createServer();
  game.attach(new WebSocketServer({ server: http, path: '/ws' }));
  await new Promise<void>((r) => http.listen(0, r));
  url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws`;
});
afterAll(() => { game.close(); http.close(); });

describe('chat server', () => {
  it('gives each account a stable public id that is not the account id', async () => {
    const a = new Client();
    const w = await a.hello();
    expect(w.uid).toBe(publicId(w.profile.id));
    expect(w.uid).not.toContain(w.profile.id);
    a.close();
  });

  it('plaza: everyone outside a match hears it, new viewers get the history and the online list', async () => {
    const a = new Client();
    const b = new Client();
    const wa = await a.hello();
    const wb = await b.hello();
    a.send({ t: 'chat', ch: 'plaza', text: '안녕 시발 www.spam.kr' });
    const got = await b.line((l) => l.ch === 'plaza' && l.uid === wa.uid);
    expect(got.text).toBe('안녕 ** ***********');
    expect(got.name).toBe(wa.profile.name);
    expect((await a.line((l) => l.id === got.id)).text).toBe(got.text); // 보낸 사람도 받는다
    // 너무 빨리 또 보내면 거절
    a.send({ t: 'chat', ch: 'plaza', text: '또' });
    expect((await a.wait('error')).message).toMatch(/1초/);
    // 광장을 열면 지난 글과 접속자 목록
    const c = new Client();
    await c.hello();
    c.send({ t: 'plaza', open: true });
    const snap = await c.wait('plaza', (m) => !!m.history);
    expect(snap.history!.some((l) => l.id === got.id)).toBe(true);
    expect(snap.users.find((u) => u.uid === wb.uid)).toMatchObject({ name: wb.profile.name, state: 'lobby', lead: wb.profile.team[0] });
    expect(snap.online).toBeGreaterThanOrEqual(3);
    // 상태가 바뀌면 목록을 다시 받는다
    b.send({ t: 'createRoom' });
    const upd = await c.wait('plaza', (m) => m.users.some((u) => u.uid === wb.uid && u.state === 'room'));
    expect(upd.history).toBeUndefined();
    for (const x of [a, b, c]) x.close();
  });

  it('plaza keeps only the latest lines', async () => {
    const xs = await Promise.all(Array.from({ length: 3 }, async () => { const x = new Client(); await x.hello(); return x; }));
    for (let i = 0; i < PLAZA_HISTORY + 5; i++) {
      xs[i % 3].send({ t: 'chat', ch: 'plaza', text: `줄 ${i}` });
      if (i % 3 === 2) await sleep(1050);
    }
    await xs[0].line((l) => l.text === `줄 ${PLAZA_HISTORY + 4}`);
    xs[0].send({ t: 'plaza', open: true });
    const snap = await xs[0].wait('plaza', (m) => !!m.history);
    expect(snap.history).toHaveLength(PLAZA_HISTORY);
    expect(snap.history!.at(-1)!.text).toBe(`줄 ${PLAZA_HISTORY + 4}`);
    for (const x of xs) x.close();
  }, 30000);

  it('invite brings a lobby player into my room, and the room has its own chat', async () => {
    const a = new Client();
    const b = new Client();
    const outsider = new Client();
    await a.hello();
    const wb = await b.hello();
    await outsider.hello();
    // 방이 없으면 부를 수 없다
    a.send({ t: 'invite', uid: wb.uid });
    expect((await a.wait('error')).message).toMatch(/방/);
    a.send({ t: 'createRoom', mode: 'duo' });
    const room = await a.wait('room');
    await sleep(3100);
    a.send({ t: 'invite', uid: wb.uid });
    const inv = await b.wait('invite');
    expect(inv).toMatchObject({ code: room.code, mode: 'duo' });
    expect((await a.wait('notice')).message).toContain(wb.profile.name);
    b.send({ t: 'joinRoom', code: inv.code });
    const joined = await a.line((l) => l.ch === 'room' && !!l.sys);
    expect(joined.text).toContain(wb.profile.name);
    b.send({ t: 'chat', ch: 'room', text: '반가워' });
    expect((await a.line((l) => l.ch === 'room' && !l.sys)).text).toBe('반가워');
    // 방 밖의 사람은 방 채팅을 받지 않는다
    await sleep(200);
    expect(outsider.msgs.some((m) => m.t === 'chat' && m.line.ch === 'room')).toBe(false);
    for (const x of [a, b, outsider]) x.close();
  }, 15000);

  it('match chat goes to the players, side chat only to my side, and plaza skips players in a match', async () => {
    const a = new Client();
    const b = new Client();
    const c = new Client();
    const lobby = new Client();
    await Promise.all([a.hello(), b.hello(), c.hello(), lobby.hello()]);
    a.send({ t: 'createRoom', mode: 'duo' });
    const room = await a.wait('room');
    b.send({ t: 'joinRoom', code: room.code });
    await b.wait('room');
    c.send({ t: 'joinRoom', code: room.code });
    await a.wait('room', (m) => m.members.length === 3);
    // 지금 편: a 빨강, b 파랑, c 빨강 → b 와 c 를 맞바꾸지 않고 시험: a·c 가 같은 편
    a.send({ t: 'startRoom' });
    const [sa, , sc] = await Promise.all([a.wait('start'), b.wait('start'), c.wait('start')]);
    expect(sa.state.players[sa.seat].side).toBe(sc.state.players[sc.seat].side);
    a.send({ t: 'chat', ch: 'side', text: '우리 편만' });
    const sideLine = await c.line((l) => l.ch === 'side');
    expect(sideLine).toMatchObject({ text: '우리 편만', seat: sa.seat });
    await sleep(1050);
    a.send({ t: 'chat', ch: 'match', text: '모두 안녕' });
    await b.line((l) => l.ch === 'match');
    expect(b.msgs.some((m) => m.t === 'chat' && m.line.ch === 'side')).toBe(false);
    // 판 도중에는 광장에 쓸 수 없고, 광장 글도 받지 않는다
    await sleep(1050);
    a.send({ t: 'chat', ch: 'plaza', text: '광장?' });
    expect((await a.wait('error')).message).toMatch(/판이 끝난 뒤/);
    lobby.send({ t: 'chat', ch: 'plaza', text: '로비에서' });
    await lobby.line((l) => l.text === '로비에서');
    await sleep(200);
    expect([a, b, c].some((x) => x.msgs.some((m) => m.t === 'chat' && m.line.ch === 'plaza' && m.line.text === '로비에서'))).toBe(false);
    for (const x of [a, b, c]) x.send({ t: 'leave' });
    for (const x of [a, b, c, lobby]) x.close();
  }, 15000);

  it('refuses names with bad words', async () => {
    const a = new Client();
    await a.hello();
    a.send({ t: 'rename', name: '병신맨' });
    expect((await a.wait('error')).message).toMatch(/쓸 수 없는/);
    a.close();
  });
});
