import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createSign, generateKeyPairSync } from 'node:crypto';
import WebSocket, { WebSocketServer } from 'ws';
import { GameServer } from '../server/game-server.ts';
import { GOOGLE_CERTS_URL, googleClientId, googleVerifier, type GoogleVerifier } from '../server/google.ts';
import { SqliteStore } from '../server/sqlite.ts';
import { MAX_TOKENS, MemoryStore, googleKey, hashToken, type ProfileStore } from '../server/store.ts';
import { PROTOCOL_VERSION, type ClientMsg, type ServerMsg } from '../src/shared/protocol.ts';

/** 가짜 Google 확인: 토큰 code-<이름> → 계정 player-<이름>, bad → 확인 실패, boom → 오류 */
const fakeGoogle: GoogleVerifier = async (code) => {
  if (code === 'boom') throw new Error('network down');
  const m = /^code-(\w+)$/.exec(code);
  return m ? `player-${m[1]}` : null;
};

class Client {
  msgs: ServerMsg[] = [];
  private waiters: { pred: (m: ServerMsg) => boolean; resolve: (m: ServerMsg) => void }[] = [];
  ws: WebSocket;
  private opened: Promise<void>;
  constructor(at: string) {
    this.ws = new WebSocket(at);
    this.opened = new Promise<void>((r) => this.ws.once('open', () => r()));
    this.ws.on('message', (d) => {
      const m = JSON.parse(String(d)) as ServerMsg;
      this.msgs.push(m);
      this.waiters = this.waiters.filter((w) => { if (w.pred(m)) { w.resolve(m); return false; } return true; });
    });
  }
  send(m: ClientMsg) { this.ws.send(JSON.stringify(m)); }
  wait<T extends ServerMsg['t']>(t: T, pred: (m: Extract<ServerMsg, { t: T }>) => boolean = () => true, ms = 5000): Promise<Extract<ServerMsg, { t: T }>> {
    const p = (m: ServerMsg) => m.t === t && pred(m as Extract<ServerMsg, { t: T }>);
    const hit = this.msgs.find(p);
    if (hit) { this.msgs.splice(this.msgs.indexOf(hit), 1); return Promise.resolve(hit as Extract<ServerMsg, { t: T }>); }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${t}`)), ms);
      this.waiters.push({ pred: p, resolve: (m) => { clearTimeout(timer); this.msgs.splice(this.msgs.indexOf(m), 1); resolve(m as Extract<ServerMsg, { t: T }>); } });
    });
  }
  async hello(token?: string) {
    await this.opened;
    this.send({ t: 'hello', v: PROTOCOL_VERSION, token, build: 'test' });
    return this.wait('welcome');
  }
  close() { this.ws.close(); }
}

async function serve(store: ProfileStore, google: GoogleVerifier | null): Promise<{ url: string; close: () => void }> {
  const game = new GameServer({ store, google, animScale: 0, botThinkMs: 0 });
  const http: Server = createServer();
  const wss = new WebSocketServer({ server: http, path: '/ws' });
  game.attach(wss);
  await new Promise<void>((r) => http.listen(0, r));
  return { url: `ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws`, close: () => { game.close(); http.close(); } };
}

describe('Google sign-in', () => {
  const store = new MemoryStore();
  let srv: { url: string; close: () => void };
  beforeAll(async () => { srv = await serve(store, fakeGoogle); });
  afterAll(() => srv.close());

  it('links a guest, then a fresh install signs straight back into that record', async () => {
    const a = new Client(srv.url);
    const wa = await a.hello();
    expect(wa.google).toBe(false);
    a.send({ t: 'rename', name: '구글러' });
    await a.wait('profile');
    a.send({ t: 'google', idToken: 'code-A' });
    expect((await a.wait('google')).state).toBe('linked');
    a.close();

    // 앱을 다시 깔았다: 새 손님 계정이 생긴 뒤 저절로 Google 로그인 → 묻지 않고 예전 기록으로
    const b = new Client(srv.url);
    const fresh = await b.hello();
    expect(fresh.profile.id).not.toBe(wa.profile.id);
    b.send({ t: 'google', idToken: 'code-A', auto: true });
    const back = await b.wait('welcome');
    expect(back.profile.id).toBe(wa.profile.id);
    expect(back.profile.name).toBe('구글러');
    expect(back.google).toBe(true);
    expect(back.token).not.toBe(wa.token);
    // 방금 만든 빈 손님 계정은 지워졌다
    expect(store.byId(fresh.profile.id)).toBeNull();
    expect(store.byToken(fresh.token)).toBeNull();
    // 두 기기의 열쇠 모두 같은 기록을 찾는다
    expect(store.byToken(wa.token)?.id).toBe(wa.profile.id);
    expect(store.byToken(back.token)?.id).toBe(wa.profile.id);
    b.close();
  });

  it('asks before switching away from a record with progress, and keeps records linked to another Google account', async () => {
    const c = new Client(srv.url);
    const wc = await c.hello();
    c.send({ t: 'rename', name: '본계정' });
    await c.wait('profile');
    c.send({ t: 'google', idToken: 'code-B' });
    await c.wait('google', (m) => m.state === 'linked');

    // 이미 쓰던 손님 계정(새로 만든 것이 아님)
    const d0 = new Client(srv.url);
    const wd = await d0.hello();
    d0.close();
    const d = new Client(srv.url);
    await d.hello(wd.token);
    d.send({ t: 'google', idToken: 'code-B' });
    const other = await d.wait('google', (m) => m.state === 'other');
    expect(other.state === 'other' && other.other.name).toBe('본계정');
    expect(d.msgs.some((m) => m.t === 'welcome')).toBe(false);
    d.send({ t: 'googleSwitch' });
    const sw = await d.wait('welcome');
    expect(sw.profile.id).toBe(wc.profile.id);
    expect(sw.google).toBe(true);
    // 그 기록을 쓰던 다른 기기는 끊긴다
    expect((await c.wait('error')).message).toContain('다른 기기');
    // Google 에 연결되지 않았던 손님 기록은 지워진다
    expect(store.byId(wd.profile.id)).toBeNull();
    d.send({ t: 'googleSwitch' });
    expect((await d.wait('error')).message).toContain('Google 로그인');

    // 다른 Google 계정(E)에 연결된 기록에서 바꾸면 그 기록은 남는다(E 로 다시 찾을 수 있다)
    const e = new Client(srv.url);
    const we = await e.hello();
    e.send({ t: 'google', idToken: 'code-E' });
    await e.wait('google', (m) => m.state === 'linked');
    e.send({ t: 'google', idToken: 'code-B' });
    await e.wait('google', (m) => m.state === 'other');
    e.send({ t: 'googleSwitch' });
    expect((await e.wait('welcome')).profile.id).toBe(wc.profile.id);
    expect(store.byId(we.profile.id)?.id).toBe(we.profile.id);
    expect(store.byGoogle(googleKey('player-E'))?.id).toBe(we.profile.id);
    d.close();
    e.close();
  });

  it('does not switch during play and reports failures without changing anything', async () => {
    const owner = new Client(srv.url);
    await owner.hello();
    owner.send({ t: 'google', idToken: 'code-P' });
    await owner.wait('google', (m) => m.state === 'linked');
    owner.close();

    const f = new Client(srv.url);
    const wf = await f.hello();
    f.send({ t: 'practice' });
    await f.wait('start');
    f.send({ t: 'google', idToken: 'code-P', auto: true });
    await f.wait('google', (m) => m.state === 'other'); // 판 도중이라 묻지 않고 바꾸지 않는다
    f.send({ t: 'googleSwitch' });
    expect((await f.wait('error')).message).toContain('대전이 끝난 뒤');
    f.send({ t: 'leave' });
    await f.wait('left');

    f.send({ t: 'google', idToken: 'bad' });
    expect((await f.wait('google', (m) => m.state === 'failed')).state).toBe('failed');
    f.send({ t: 'google', idToken: 'boom' });
    const boom = await f.wait('google', (m) => m.state === 'failed');
    expect(boom.state === 'failed' && boom.message).toContain('잠시 뒤');
    f.send({ t: 'google', idToken: '' });
    await f.wait('google', (m) => m.state === 'failed');
    // 이 계정을 X 에 연결한 뒤 다른 Google 계정(Y, 아직 아무 기록도 없음)으로는 연결을 바꾸지 않는다
    f.send({ t: 'google', idToken: 'code-X' });
    await f.wait('google', (m) => m.state === 'linked');
    f.send({ t: 'google', idToken: 'code-Y' });
    const y = await f.wait('google', (m) => m.state === 'failed');
    expect(y.state === 'failed' && y.message).toContain('다른 Google 계정');
    expect(store.byGoogle(googleKey('player-X'))?.id).toBe(wf.profile.id);
    expect(store.byGoogle(googleKey('player-Y'))).toBeNull();
    f.close();
  });

  it('deleting the account removes the Google link too', async () => {
    const g = new Client(srv.url);
    const wg = await g.hello();
    g.send({ t: 'google', idToken: 'code-G' });
    await g.wait('google', (m) => m.state === 'linked');
    g.send({ t: 'deleteAccount' });
    await g.wait('deleted');
    g.close();
    expect(store.byGoogle(googleKey('player-G'))).toBeNull();
    const h = new Client(srv.url);
    const wh = await h.hello();
    h.send({ t: 'google', idToken: 'code-G' });
    await h.wait('google', (m) => m.state === 'linked');
    expect(wh.profile.id).not.toBe(wg.profile.id);
    h.close();
  });

  it('refuses Google sign-in when the server has no Google settings', async () => {
    const off = await serve(new MemoryStore(), null);
    const a = new Client(off.url);
    expect((await a.hello()).google).toBe(false);
    a.send({ t: 'google', idToken: 'code-A' });
    const r = await a.wait('google');
    expect(r.state === 'failed' && r.message).toContain('아직');
    a.close();
    off.close();
  });
});

describe('store: Google keys and extra tokens', () => {
  it('sqlite: links, finds, adds device tokens (keeping the newest) and deletes everything', () => {
    const st = new SqliteStore(':memory:');
    const [t0, p] = st.create(1);
    const [, q] = st.create(1);
    expect(st.googleLinked(p.id)).toBe(false);
    st.linkGoogle(p.id, googleKey('pp'));
    expect(st.googleLinked(p.id)).toBe(true);
    expect(st.byGoogle(googleKey('pp'))?.id).toBe(p.id);
    expect(() => st.linkGoogle(q.id, googleKey('pp'))).toThrow(); // 한 Google 계정은 한 기록에만
    const extra = Array.from({ length: MAX_TOKENS + 2 }, (_, i) => st.addToken(p.id, 10 + i));
    expect(st.byToken(t0)?.id).toBe(p.id);
    expect(st.byToken(extra[0])).toBeNull();
    expect(st.byToken(extra[1])).toBeNull();
    for (const t of extra.slice(2)) expect(st.byToken(t)?.id).toBe(p.id);
    st.delete(p.id);
    for (const t of [t0, ...extra]) expect(st.byToken(t)).toBeNull();
    expect(st.byGoogle(googleKey('pp'))).toBeNull();
    st.close();
  });

  it('sqlite: purge drops extra tokens of purged accounts', () => {
    const st = new SqliteStore(':memory:');
    const [, p] = st.create(1000);
    const t = st.addToken(p.id, 1000);
    expect(st.purge(2000)).toBe(1);
    expect(st.byToken(t)).toBeNull();
    st.close();
  });

  it('sqlite: opens a database made before Google sign-in and keeps its accounts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'balloon-marble-old-'));
    const file = join(dir, 'game.db');
    const old = new DatabaseSync(file);
    old.exec('CREATE TABLE profiles (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, data TEXT NOT NULL, updated_at INTEGER NOT NULL)');
    const prof = { id: 'old1', name: '옛손님', coins: 5, chars: { dao: 1, bazzi: 1, dizni: 1 }, team: ['dizni', 'dao', 'bazzi'], stats: { games: 3, firsts: 1 }, createdAt: 1 };
    old.prepare('INSERT INTO profiles VALUES (?, ?, ?, ?)').run('old1', hashToken('old-token'), JSON.stringify(prof), 1);
    old.close();
    const st = new SqliteStore(file);
    expect(st.byToken('old-token')?.name).toBe('옛손님');
    st.linkGoogle('old1', googleKey('o'));
    expect(st.byGoogle(googleKey('o'))?.id).toBe('old1');
    st.close();
    const again = new SqliteStore(file); // 두 번째로 열어도 괜찮다
    expect(again.googleLinked('old1')).toBe(true);
    again.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('memory store keeps the same rules', () => {
    const st = new MemoryStore();
    const [t0, p] = st.create(1);
    st.linkGoogle(p.id, googleKey('m'));
    const extra = Array.from({ length: MAX_TOKENS + 1 }, () => st.addToken(p.id, 2));
    expect(st.byToken(t0)?.id).toBe(p.id);
    expect(st.byToken(extra[0])).toBeNull();
    expect(st.byToken(extra[MAX_TOKENS])?.id).toBe(p.id);
    st.delete(p.id);
    expect(st.byGoogle(googleKey('m'))).toBeNull();
    expect(st.googleLinked(p.id)).toBe(false);
  });
});

describe('googleVerifier (ID token)', () => {
  const CLIENT = '1234-web.apps.googleusercontent.com';
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
  const NOW = 1_800_000_000;
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  function token(claims: Record<string, unknown>, opts: { kid?: string; key?: typeof privateKey; alg?: string } = {}) {
    const head = b64({ alg: opts.alg ?? 'RS256', kid: opts.kid ?? 'k1', typ: 'JWT' });
    const body = b64({ iss: 'https://accounts.google.com', aud: CLIENT, sub: '109876543210', iat: NOW - 10, exp: NOW + 3600, email: 'x@example.com', name: '누군가', ...claims });
    const sig = createSign('RSA-SHA256').update(`${head}.${body}`).sign(opts.key ?? privateKey).toString('base64url');
    return `${head}.${body}.${sig}`;
  }
  function certs() {
    const calls: string[] = [];
    const fetchImpl = (async (url: string | URL) => {
      calls.push(String(url));
      return new Response(JSON.stringify({ keys: [jwk] }), { status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=20000' } });
    }) as typeof fetch;
    return { calls, fetchImpl };
  }

  it('reads the client id from the environment', () => {
    expect(googleClientId({})).toBeNull();
    expect(googleClientId({ GOOGLE_WEB_CLIENT_ID: 'nope' })).toBeNull();
    expect(googleClientId({ GOOGLE_WEB_CLIENT_ID: ` ${CLIENT} ` })).toBe(CLIENT);
  });

  it('accepts a token signed by Google for this client and returns only the account number', async () => {
    const { calls, fetchImpl } = certs();
    const v = googleVerifier(CLIENT, { fetchImpl, now: () => NOW });
    expect(await v(token({}))).toBe('109876543210');
    expect(await v(token({ iss: 'accounts.google.com' }))).toBe('109876543210');
    expect(calls).toEqual([GOOGLE_CERTS_URL]); // 공개 키는 한 번만 받는다
  });

  it('refuses tokens for another app, expired, forged, or oddly shaped', async () => {
    const { fetchImpl } = certs();
    const v = googleVerifier(CLIENT, { fetchImpl, now: () => NOW });
    expect(await v(token({ aud: 'other.apps.googleusercontent.com' }))).toBeNull();
    expect(await v(token({ exp: NOW - 3600 }))).toBeNull();
    expect(await v(token({ iat: NOW + 3600 }))).toBeNull();
    expect(await v(token({ iss: 'https://evil.example.com' }))).toBeNull();
    expect(await v(token({}, { key: other.privateKey }))).toBeNull(); // 다른 키로 서명
    expect(await v(token({}, { alg: 'none' }))).toBeNull();
    expect(await v(token({ sub: '../x' }))).toBeNull();
    const t = token({});
    const [h, , sig] = t.split('.');
    expect(await v(`${h}.${b64({ iss: 'https://accounts.google.com', aud: CLIENT, sub: '1', exp: NOW + 99 })}.${sig}`)).toBeNull(); // 내용을 바꿈
    expect(await v('a.b')).toBeNull();
    expect(await v('x'.repeat(5000))).toBeNull();
  });

  it('fetches the keys again for an unknown key id, but not on every request', async () => {
    const { calls, fetchImpl } = certs();
    let t = NOW;
    const v = googleVerifier(CLIENT, { fetchImpl, now: () => t });
    expect(await v(token({}))).not.toBeNull();
    expect(await v(token({}, { kid: 'k9' }))).toBeNull();
    expect(calls).toHaveLength(1); // 방금 받았으니 다시 받지 않는다
    t += 60;
    expect(await v(token({}, { kid: 'k9' }))).toBeNull();
    expect(calls).toHaveLength(2); // 시간이 지나면 모르는 키로 한 번 다시 받는다
  });

  it('returns null when Google cannot be reached', async () => {
    const down = (async () => new Response('no', { status: 503 })) as typeof fetch;
    expect(await googleVerifier(CLIENT, { fetchImpl: down, now: () => NOW })(token({}))).toBeNull();
  });
});
