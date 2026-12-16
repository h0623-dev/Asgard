import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocketServer } from 'ws';
import { AdminGuard, adminFetch } from '../server/admin.ts';
import { GameServer } from '../server/game-server.ts';
import { MemoryStore, publicId, type ProfileStore } from '../server/store.ts';
import { SqliteStore } from '../server/sqlite.ts';
import { newProfile, repairProfile, type Profile } from '../src/shared/progression.ts';
import {
  REPORTS_PER_DAY, REPORT_TEXT_MAX, SANCTION_REPORTERS, cleanReportText, isReportReason, kstTime, muteText,
} from '../src/shared/report.ts';
import { Client as WsClient } from './helpers/ws-client.ts';

describe('report rules', () => {
  it('knows the reasons and tidies the text', () => {
    expect(isReportReason('chat')).toBe(true);
    expect(isReportReason('spam')).toBe(false);
    expect(cleanReportText('  욕을\n\n계속\t해요 ')).toBe('욕을 계속 해요');
    expect(cleanReportText(3)).toBe('');
    expect([...cleanReportText('가'.repeat(300))]).toHaveLength(REPORT_TEXT_MAX);
  });

  it('shows times in Korea time', () => {
    expect(kstTime(Date.UTC(2026, 11, 17, 12, 5))).toBe('12/17 21:05');
    expect(muteText(Date.UTC(2026, 11, 17, 12, 5))).toContain('12/17 21:05까지');
  });

  it('old profiles get no chat block', () => {
    const p = newProfile('x', '손님', 1) as unknown as Record<string, unknown>;
    delete p.mutedUntil;
    expect(repairProfile(p as unknown as Profile).mutedUntil).toBe(0);
  });
});

const stores: [string, () => ProfileStore][] = [
  ['memory', () => new MemoryStore()],
  ['sqlite', () => new SqliteStore(':memory:')],
];
for (const [kind, make] of stores) {
  describe(`report records (${kind} store)`, () => {
    it('finds people by public id, keeps reports, counts reporters, purges and forgets', () => {
      const st = make();
      const [, a] = st.create(1);
      const [, b] = st.create(1);
      const [, c] = st.create(1);
      expect(st.byPublicId(publicId(b.id))?.id).toBe(b.id);
      expect(st.byPublicId('nobody')).toBeNull();
      const base = { text: '', context: '{}' };
      st.addReport({ ...base, at: 100, reporter: a.id, target: b.id, reason: 'chat', counted: true });
      st.addReport({ ...base, at: 200, reporter: c.id, target: b.id, reason: 'chat', counted: false });
      st.addReport({ ...base, at: 300, reporter: c.id, target: b.id, reason: 'name', counted: true });
      expect(st.reportsBy(c.id, 150).map((r) => r.at).sort()).toEqual([200, 300]);
      expect(st.reportersOf(b.id, 'chat', 0)).toEqual([a.id]); // 판 수가 적은 신고자(counted=false)는 세지 않는다
      expect(st.reportersOf(b.id, 'chat', 100)).toEqual([]);
      st.markHandled(b.id, 'chat');
      expect(st.reportersOf(b.id, 'chat', 0)).toEqual([]);
      expect(st.reportersOf(b.id, 'name', 0)).toEqual([c.id]);
      const list = st.reports(10);
      expect(list.map((r) => r.at)).toEqual([300, 200, 100]); // 최근 것부터
      expect(list[2]).toMatchObject({ reporter: a.id, target: b.id, reason: 'chat', counted: true, handled: true });
      expect(st.purgeReports(150)).toBe(1);
      expect(st.reports(10)).toHaveLength(2);
      st.delete(c.id); // 계정을 지우면 그 사람이 하거나 받은 신고도 지운다
      expect(st.reports(10)).toHaveLength(0);
      st.close();
    });
  });
}

describe('report records in an older database', () => {
  it('fills public ids for accounts made before reports existed', () => {
    const dir = mkdtempSync(join(tmpdir(), 'report-'));
    try {
      const file = join(dir, 'game.db');
      const old = new DatabaseSync(file);
      old.exec('CREATE TABLE profiles (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, data TEXT NOT NULL, updated_at INTEGER NOT NULL)');
      old.prepare('INSERT INTO profiles (id, token_hash, data, updated_at) VALUES (?, ?, ?, ?)').run('old1', 'h1', JSON.stringify(newProfile('old1', '옛손님', 1)), 1);
      old.close();
      const st = new SqliteStore(file);
      expect(st.byPublicId(publicId('old1'))?.name).toBe('옛손님');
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
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  store = new MemoryStore();
  game = new GameServer({ store, animScale: 0, botThinkMs: 0, turnSeconds: 30, battleSeconds: 30, queueSeconds: 30, plazaMs: 50 });
  http = createServer();
  game.attach(new WebSocketServer({ server: http, path: '/ws' }));
  await new Promise<void>((r) => http.listen(0, r));
  url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws`;
});
afterAll(() => { game.close(); http.close(); });

/** 판을 games 판 한 사람으로 접속(누적 제재에 세는 신고자) */
async function veteran(games: number) {
  const first = new Client();
  const w = await first.hello();
  first.close();
  const p = store.byId(w.profile.id)!;
  store.save({ ...p, stats: { ...p.stats, games } });
  await sleep(20);
  const c = new Client();
  const again = await c.hello(w.token);
  return { c, w: again };
}

describe('report server', () => {
  it('saves a report with the target\'s recent chat, and refuses self, repeats and unknown people', async () => {
    const a = new Client();
    const b = new Client();
    const wa = await a.hello();
    const wb = await b.hello();
    b.send({ t: 'chat', ch: 'plaza', text: '나쁜 말 대신 하는 말' });
    await a.line((l) => l.text === '나쁜 말 대신 하는 말');
    a.send({ t: 'report', uid: wb.uid, reason: 'chat', text: '계속\n도배해요' });
    expect((await a.wait('notice')).message).toContain('신고를 받았어요');
    const row = store.reports(10).find((r) => r.reporter === wa.profile.id)!;
    expect(row).toMatchObject({ target: wb.profile.id, reason: 'chat', text: '계속 도배해요', counted: false });
    const ctx = JSON.parse(row.context);
    expect(ctx.name).toBe(wb.profile.name);
    expect(ctx.where).toBe('광장·친구');
    expect(ctx.chat.map((l: { text: string }) => l.text)).toEqual(['나쁜 말 대신 하는 말']);
    await sleep(3100);
    a.send({ t: 'report', uid: wb.uid, reason: 'name' });
    expect((await a.wait('error')).message).toContain('오늘 이미 신고');
    await sleep(3100);
    a.send({ t: 'report', uid: wa.uid, reason: 'chat' });
    expect((await a.wait('error')).message).toContain('나를 신고할 수 없어요');
    a.send({ t: 'report', uid: 'no-such-uid', reason: 'chat' });
    expect((await a.wait('error')).message).toContain('찾지 못했어요');
    a.send({ t: 'report', uid: wb.uid, reason: 'hate' });
    expect((await a.wait('error')).message).toContain('사유');
    a.close();
    b.close();
  }, 15000);

  it('reaches people who are not online, and stops at the daily limit', async () => {
    const a = new Client();
    const wa = await a.hello();
    const targets = Array.from({ length: REPORTS_PER_DAY + 1 }, () => store.create(Date.now())[1]);
    // 3초 간격을 기다리지 않게 저장소에 미리 넣어 둔다
    for (const t of targets.slice(0, REPORTS_PER_DAY - 1)) store.addReport({ at: Date.now(), reporter: wa.profile.id, target: t.id, reason: 'etc', text: '', context: '{}', counted: false });
    a.send({ t: 'report', uid: publicId(targets[REPORTS_PER_DAY - 1].id), reason: 'play' }); // 접속하지 않은 사람
    expect((await a.wait('notice')).message).toContain('신고를 받았어요');
    await sleep(3100);
    a.send({ t: 'report', uid: publicId(targets[REPORTS_PER_DAY].id), reason: 'play' });
    expect((await a.wait('error')).message).toContain(`하루에 ${REPORTS_PER_DAY}번까지`);
    a.close();
  }, 10000);

  it('blocks chat for a day when several players report chat; new accounts do not count', async () => {
    const t = new Client();
    const wt = await t.hello();
    // 판을 거의 안 한 사람들의 신고는 세지 않는다
    for (let i = 0; i < SANCTION_REPORTERS; i++) {
      const n = new Client();
      await n.hello();
      n.send({ t: 'report', uid: wt.uid, reason: 'chat' });
      await n.wait('notice');
      n.close();
    }
    expect(store.byId(wt.profile.id)!.mutedUntil).toBe(0);
    for (let i = 0; i < SANCTION_REPORTERS; i++) {
      const { c } = await veteran(5);
      c.send({ t: 'report', uid: wt.uid, reason: 'chat' });
      await c.wait('notice');
      c.close();
    }
    const muted = await t.wait('profile', (m) => m.profile.mutedUntil > Date.now());
    expect(muted.note).toContain('채팅을 쓸 수 없어요');
    expect(muted.profile.mail[0]).toMatchObject({ title: '채팅이 잠시 막혔어요', coins: 0 });
    expect(muted.profile.mutedUntil - Date.now()).toBeGreaterThan(23 * 3600_000);
    t.send({ t: 'chat', ch: 'plaza', text: '안녕' });
    expect((await t.wait('error')).message).toBe(muteText(muted.profile.mutedUntil));
    // 처리한 신고는 다시 세지 않는다(한 번 더 신고해도 다시 막지 않음)
    expect(store.reportersOf(wt.profile.id, 'chat', 0)).toEqual([]);
    // 0코인 우편은 읽기만 한다
    t.send({ t: 'mailClaim', id: muted.profile.mail[0].id });
    expect((await t.wait('profile', (m) => !!m.note)).note).toBe('우편을 읽었어요');
    t.close();
  }, 20000);

  it('changes the name to a guest name when several players report it', async () => {
    const t = new Client();
    const wt = await t.hello();
    t.send({ t: 'rename', name: '이상한이름' });
    await t.wait('profile', (m) => m.profile.name === '이상한이름');
    for (let i = 0; i < SANCTION_REPORTERS; i++) {
      const { c } = await veteran(3);
      c.send({ t: 'report', uid: wt.uid, reason: 'name', text: '이름이 나빠요' });
      await c.wait('notice');
      c.close();
    }
    const renamed = await t.wait('profile', (m) => m.profile.name !== '이상한이름');
    expect(renamed.profile.name).toMatch(/^손님\d{4}$/);
    expect(renamed.note).toContain('닉네임을');
    expect(renamed.profile.mail[0].title).toBe('닉네임이 바뀌었어요');
    expect(store.byId(wt.profile.id)!.name).toBe(renamed.profile.name);
    t.close();
  }, 20000);

  it('tells the public id of human seats in a match, and reports from a match say so', async () => {
    const a = new Client();
    const b = new Client();
    const wa = await a.hello();
    const wb = await b.hello();
    a.send({ t: 'createRoom', mode: 'solo' });
    const room = await a.wait('room');
    b.send({ t: 'joinRoom', code: room.code });
    await b.wait('room', (m) => m.members.length === 2);
    a.send({ t: 'startRoom' });
    const start = await a.wait('start');
    const humans = start.seats.filter((x) => !x.bot);
    expect(humans.map((x) => x.uid).sort()).toEqual([wa.uid, wb.uid].sort());
    expect(start.seats.filter((x) => x.bot).every((x) => x.uid === undefined)).toBe(true);
    a.send({ t: 'report', uid: wb.uid, reason: 'play' });
    await a.wait('notice');
    const row = store.reports(5).find((r) => r.reporter === wa.profile.id)!;
    expect(JSON.parse(row.context).where).toBe('판(개인전, 친선전)');
    a.close();
    b.close();
  }, 10000);
});

describe('operator page', () => {
  const TOKEN = 'admin-token-for-tests-123';
  const req = (path: string, init: RequestInit = {}, token = TOKEN) => new Request(`http://x${path}`, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` } });

  it('does not exist without a token', async () => {
    const res = await adminFetch(new Request('http://x/admin/reports'), game, undefined, new AdminGuard());
    expect(res.status).toBe(404);
    expect((await adminFetch(req('/admin/reports.json'), game, 'short', new AdminGuard())).status).toBe(404);
  });

  it('serves the page without data, and lists reports only with the right token', async () => {
    const guard = new AdminGuard();
    const page = await adminFetch(new Request('http://x/admin/reports'), game, TOKEN, guard);
    expect(page.status).toBe(200);
    expect(page.headers.get('Cache-Control')).toBe('no-store');
    expect(await page.text()).toContain('신고 보기');
    expect((await adminFetch(req('/admin/reports.json', {}, 'wrong-token-wrong-token'), game, TOKEN, guard)).status).toBe(401);
    const ok = await adminFetch(req('/admin/reports.json'), game, TOKEN, guard);
    expect(ok.status).toBe(200);
    const { reports } = await ok.json() as { reports: { reasonName: string; target: { uid: string; name: string }; reporter: { name: string } }[] };
    expect(reports.length).toBeGreaterThan(0);
    expect(reports[0].reasonName).toBeTruthy();
    expect(reports[0].target.uid).toHaveLength(12);
  });

  it('lets the operator block chat, lift it, rename and mark done', async () => {
    const guard = new AdminGuard();
    const [, p] = store.create(Date.now());
    const uid = publicId(p.id);
    const act = async (body: Record<string, unknown>) => (await (await adminFetch(req('/admin/reports/act', { method: 'POST', body: JSON.stringify(body) }), game, TOKEN, guard)).json()) as { message?: string; error?: string };
    expect((await act({ uid, act: 'mute' })).message).toContain('막았어요');
    expect(store.byId(p.id)!.mutedUntil).toBeGreaterThan(Date.now());
    expect(store.byId(p.id)!.mail[0].body).toContain('운영 정책에 따라');
    expect((await act({ uid, act: 'unmute' })).message).toContain('풀었어요');
    expect(store.byId(p.id)!.mutedUntil).toBe(0);
    expect((await act({ uid, act: 'rename' })).message).toMatch(/손님\d{4}/);
    store.addReport({ at: Date.now(), reporter: 'r', target: p.id, reason: 'play', text: '', context: '{}', counted: true });
    expect((await act({ uid, act: 'done', reason: 'play' })).message).toContain('처리함');
    expect(store.reportersOf(p.id, 'play', 0)).toEqual([]);
    expect((await act({ uid, act: 'ban' })).error).toBeTruthy();
    expect((await act({ uid: 'nobody', act: 'mute' })).message).toContain('찾지 못했어요');
  });

  it('stops guessing after 10 wrong tokens a minute', async () => {
    const guard = new AdminGuard();
    for (let i = 0; i < 10; i++) expect((await adminFetch(req('/admin/reports.json', {}, `bad-${i}`), game, TOKEN, guard)).status).toBe(401);
    expect((await adminFetch(req('/admin/reports.json'), game, TOKEN, guard)).status).toBe(429);
  });
});
