import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer } from 'ws';
import { AdminGuard, adminFetch } from '../server/admin.ts';
import { GameServer } from '../server/game-server.ts';
import { MemoryStore, type ProfileStore } from '../server/store.ts';
import { SqliteStore } from '../server/sqlite.ts';
import {
  GIFT_CODE_CHARS, GIFT_CODE_LEN, GIFT_TRY_MAX, cleanGiftReward, formatGiftCode, giftText, giveGift, normalizeGiftCode,
} from '../src/shared/gift.ts';
import { DUPLICATE_REFUND, DUPLICATE_SHARDS, newProfile } from '../src/shared/progression.ts';
import { Client as WsClient } from './helpers/ws-client.ts';

describe('gift code rules', () => {
  it('reads codes the way people type them', () => {
    expect(normalizeGiftCode(' abcd-efgh-jkmn ')).toBe('ABCDEFGHJKMN');
    expect(normalizeGiftCode('boom hill 2027')).toBe('BOOMHILL2027');
    expect(normalizeGiftCode('abc')).toBeNull();
    expect(normalizeGiftCode('A'.repeat(21))).toBeNull();
    expect(normalizeGiftCode('선물코드')).toBeNull();
    expect(normalizeGiftCode('ABCD!')).toBeNull();
    expect(normalizeGiftCode(1234)).toBeNull();
    expect(formatGiftCode('ABCDEFGHJKMN')).toBe('ABCD-EFGH-JKMN');
    expect(formatGiftCode('BOOMHILL27')).toBe('BOOM-HILL-27');
    // 만드는 코드에는 헷갈리는 글자가 없다
    for (const c of '0O1IL') expect(GIFT_CODE_CHARS).not.toContain(c);
  });

  it('checks rewards', () => {
    expect(cleanGiftReward({ coins: 300 })).toEqual({ coins: 300, chars: [], decos: [] });
    expect(cleanGiftReward({ coins: 0, chars: ['uni', 'uni'], decos: ['crown'] })).toEqual({ coins: 0, chars: ['uni'], decos: ['crown'] });
    expect(cleanGiftReward({ coins: 0 })).toBeNull(); // 아무것도 없는 선물
    expect(cleanGiftReward({ coins: -1 })).toBeNull();
    expect(cleanGiftReward({ coins: 200_000 })).toBeNull();
    expect(cleanGiftReward({ coins: 10, chars: ['nobody'] })).toBeNull();
    expect(cleanGiftReward({ coins: 10, decos: ['toString'] })).toBeNull();
    expect(cleanGiftReward({ coins: 10, chars: 'uni' })).toBeNull();
    expect(cleanGiftReward(null)).toBeNull();
    expect(giftText({ coins: 300, chars: ['uni'], decos: ['crown'] })).toBe('300코인, 우니, 왕관');
  });

  it('gives coins, new characters and decos; characters you have become shards, decos coins', () => {
    const p = { ...newProfile('x', '손님', 1), coins: 100 };
    const { profile, got } = giveGift(p, { coins: 300, chars: ['uni', 'dao'], decos: ['crown'] });
    expect(profile.chars.uni).toBe(1);
    expect(profile.chars.dao).toBe(p.chars.dao); // 이미 있던 캐릭터는 레벨 그대로
    // 장식·물풍선·주사위는 대표 캐릭터(팀 첫 자리 디지니)가, 이름표는 계정이 받는다
    expect(profile.charDecos).toEqual({ dizni: ['crown'] });
    expect(profile.decos).toEqual([]);
    expect(profile.coins).toBe(100 + 300);
    expect(profile.shards).toEqual({ dao: DUPLICATE_SHARDS.common }); // 이미 있던 캐릭터는 뽑기처럼 조각으로
    expect(got).toEqual(['300코인', '캐릭터 우니', `다오(이미 있어서 조각 ${DUPLICATE_SHARDS.common}개)`, '왕관(디지니에게)']);
    const again = giveGift(profile, { coins: 0, chars: [], decos: ['crown', 'plate_gold'] });
    expect(again.profile.coins).toBe(profile.coins + DUPLICATE_REFUND);
    expect(again.got).toEqual([`왕관(디지니에게 이미 있어서 ${DUPLICATE_REFUND}코인)`, '황금 반짝이']);
    expect(again.profile.charDecos.dizni).toEqual(['crown']);
    expect(again.profile.decos).toEqual(['plate_gold']);
    // 대표 캐릭터를 바꾸면 그 캐릭터가 받는다(다른 캐릭터가 가진 것과 따로)
    const dao = giveGift({ ...again.profile, team: ['dao', 'dizni', 'bazzi'] }, { coins: 0, chars: [], decos: ['crown'] });
    expect(dao.got).toEqual(['왕관(다오에게)']);
    expect(dao.profile.charDecos).toEqual({ dizni: ['crown'], dao: ['crown'] });
  });
});

const stores: [string, () => ProfileStore][] = [
  ['memory', () => new MemoryStore()],
  ['sqlite', () => new SqliteStore(':memory:')],
];
for (const [kind, make] of stores) {
  describe(`gift code records (${kind} store)`, () => {
    it('keeps codes, counts uses, groups, stops, and forgets deleted accounts', () => {
      const st = make();
      const [, a] = st.create(1);
      const [, b] = st.create(1);
      const base = { title: '선물', reward: '{"coins":10}', starts: 0, ends: 0, createdAt: 5 };
      expect(st.addGiftCodes([{ ...base, code: 'SHARED1', grp: 'code:SHARED1', maxUses: 0 }])).toBe(1);
      expect(st.addGiftCodes([{ ...base, code: 'SHARED1', grp: 'code:SHARED1', maxUses: 0 }])).toBe(0); // 이미 있는 코드
      expect(st.addGiftCodes(['AAAA', 'BBBB', 'CCCC'].map((code) => ({ ...base, code, grp: 'batch:카드', maxUses: 1, createdAt: 9 })))).toBe(3);
      expect(st.giftCode('SHARED1')).toMatchObject({ grp: 'code:SHARED1', uses: 0, active: true, maxUses: 0 });
      expect(st.giftCode('NOPE')).toBeNull();
      expect(st.giftGroupExists('batch:카드')).toBe(true);
      expect(st.giftGroupExists('batch:없음')).toBe(false);
      st.useGift('AAAA', 'batch:카드', a.id, 10);
      expect(st.giftUsed('batch:카드', a.id)).toBe(true);
      expect(st.giftUsed('batch:카드', b.id)).toBe(false);
      expect(st.giftCode('AAAA')!.uses).toBe(1);
      const groups = st.giftGroups(10);
      expect(groups.map((g) => g.grp)).toEqual(['batch:카드', 'code:SHARED1']); // 새것부터
      expect(groups[0]).toMatchObject({ codes: 3, uses: 1, maxUses: 1, sample: 'AAAA', active: true });
      expect(st.giftCodesOf('batch:카드')).toEqual([
        { code: 'AAAA', uses: 1, maxUses: 1 }, { code: 'BBBB', uses: 0, maxUses: 1 }, { code: 'CCCC', uses: 0, maxUses: 1 },
      ]);
      expect(st.setGiftActive('batch:카드', false)).toBe(3);
      expect(st.giftCode('BBBB')!.active).toBe(false);
      expect(st.setGiftActive('batch:없음', false)).toBe(0);
      st.delete(a.id); // 계정을 지우면 받은 기록도 지운다(코드의 사용 수는 그대로)
      expect(st.giftUsed('batch:카드', a.id)).toBe(false);
      expect(st.giftCode('AAAA')!.uses).toBe(1);
      st.close();
    });
  });
}

let http: Server;
let game: GameServer;
let store: MemoryStore;
let url = '';
class Client extends WsClient { constructor() { super(url); } }
const TOKEN = 'admin-token-for-tests-123';

beforeAll(async () => {
  store = new MemoryStore();
  game = new GameServer({ store, animScale: 0, botThinkMs: 0, turnSeconds: 30, queueSeconds: 30, plazaMs: 50 });
  http = createServer();
  game.attach(new WebSocketServer({ server: http, path: '/ws' }));
  await new Promise<void>((r) => http.listen(0, r));
  url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws`;
});
afterAll(() => { game.close(); http.close(); });

/** 운영자로 코드 만들기 */
function create(body: Record<string, unknown>) {
  const r = game.giftCreate({ title: '테스트 선물', reward: { coins: 100 }, kind: 'shared', ...body });
  if (!r.ok) throw new Error(r.error);
  return r;
}
/** 코드를 넣고 선물(gift) 또는 오류(error) 답을 기다린다 */
async function redeem(c: Client, code: string): Promise<{ ok: true; title: string; got: string[] } | { ok: false; error: string }> {
  c.drain();
  c.send({ t: 'redeem', code });
  const until = Date.now() + 6000;
  for (;;) {
    const m = c.msgs.find((x) => x.t === 'gift' || x.t === 'error');
    if (m) {
      c.msgs.splice(c.msgs.indexOf(m), 1);
      if (m.t === 'gift') return { ok: true, title: m.title, got: m.got };
      if (m.t === 'error') return { ok: false, error: m.message };
    }
    if (Date.now() > until) throw new Error('no answer to redeem');
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe('gift code server', () => {
  it('gives the gift once per account, even with dashes and small letters', async () => {
    create({ code: 'WELCOME2027', reward: { coins: 300, chars: ['uni'], decos: ['crown'] }, title: '환영 선물' });
    const a = new Client();
    const w = await a.hello();
    const before = w.profile.coins;
    a.send({ t: 'redeem', code: 'welcome-2027' });
    const prof = await a.wait('profile');
    const gift = await a.wait('gift');
    expect(gift.title).toBe('환영 선물');
    expect(gift.got).toEqual(['300코인', '캐릭터 우니', '왕관(디지니에게)']);
    expect(prof.profile.coins).toBe(before + 300);
    expect(prof.profile.chars.uni).toBe(1);
    expect(store.byId(w.profile.id)!.charDecos.dizni).toContain('crown');
    expect(await redeem(a, 'WELCOME2027')).toEqual({ ok: false, error: '이미 받은 선물이에요' });
    // 다른 사람은 받을 수 있다
    const b = new Client();
    await b.hello();
    expect((await redeem(b, 'WELCOME2027')).ok).toBe(true);
    expect(store.giftCode('WELCOME2027')!.uses).toBe(2);
    a.close();
    b.close();
  });

  it('stops at the limit, before the start, after the end, and when the operator stops it', async () => {
    create({ code: 'FIRSTONE', maxUses: 1 });
    create({ code: 'LATER', starts: Date.now() + 3600_000 });
    const ended = create({ code: 'ENDSOON', ends: Date.now() + 50 });
    create({ code: 'STOPME' });
    const a = new Client();
    const b = new Client();
    await a.hello();
    await b.hello();
    expect((await redeem(a, 'FIRSTONE')).ok).toBe(true);
    expect(await redeem(b, 'FIRSTONE')).toEqual({ ok: false, error: '이미 쓴 코드예요' });
    expect(await redeem(b, 'LATER')).toEqual({ ok: false, error: '아직 쓸 수 없는 코드예요' });
    await new Promise((r) => setTimeout(r, 80));
    expect(ended.ok).toBe(true);
    expect(await redeem(b, 'ENDSOON')).toEqual({ ok: false, error: '기한이 지난 코드예요' });
    expect(game.giftToggle('code:STOPME', false)).toContain('멈췄어요');
    expect(await redeem(b, 'STOPME')).toEqual({ ok: false, error: '더는 쓸 수 없는 코드예요' });
    expect(game.giftToggle('code:STOPME', true)).toContain('다시');
    expect((await redeem(b, 'STOPME')).ok).toBe(true);
    a.close();
    b.close();
  });

  it('one-time codes: each code once, and one code per batch for each account', async () => {
    const r = create({ kind: 'single', count: 3, name: '시리얼 카드', reward: { coins: 50 } });
    expect(r.codes).toHaveLength(3);
    for (const c of r.codes) expect(c).toMatch(new RegExp(`^[${GIFT_CODE_CHARS}]{${GIFT_CODE_LEN}}$`));
    const [c1, c2] = r.codes;
    const a = new Client();
    const b = new Client();
    await a.hello();
    await b.hello();
    expect((await redeem(a, formatGiftCode(c1!))).ok).toBe(true);
    expect(await redeem(b, c1!)).toEqual({ ok: false, error: '이미 쓴 코드예요' });
    expect(await redeem(a, c2!)).toEqual({ ok: false, error: '이미 받은 선물이에요' }); // 같은 묶음
    expect((await redeem(b, c2!)).ok).toBe(true);
    a.close();
    b.close();
  });

  it('wrong codes: a few tries, then a short wait', async () => {
    create({ code: 'RIGHTCODE' });
    const a = new Client();
    await a.hello();
    for (let i = 0; i < GIFT_TRY_MAX; i++) expect((await redeem(a, `WRONG${i}X`)).ok).toBe(false);
    const blocked = await redeem(a, 'RIGHTCODE');
    expect(blocked.ok).toBe(false);
    expect(!blocked.ok && blocked.error).toContain('분 뒤에 다시');
    expect(await redeem(a, '!!')).toMatchObject({ ok: false });
    a.close();
  });

  it('checks what the operator asks for', () => {
    const bad = (body: Record<string, unknown>) => {
      const r = game.giftCreate({ title: '선물', reward: { coins: 10 }, kind: 'shared', ...body });
      return r.ok ? '' : r.error;
    };
    expect(bad({ title: '' })).toContain('선물 이름');
    expect(bad({ title: '가'.repeat(31) })).toContain('선물 이름');
    expect(bad({ reward: { coins: 0 } })).toContain('보상');
    expect(bad({ code: '너무짧' })).toContain('영어 대문자');
    expect(bad({ code: 'WELCOME2027' })).toContain('이미 있는 코드');
    expect(bad({ ends: Date.now() - 1 })).toContain('끝나는 때');
    expect(bad({ kind: 'other' })).toContain('방식');
    expect(bad({ kind: 'single', count: 0 })).toContain('코드 수');
    expect(bad({ kind: 'single', count: 1, name: '시리얼 카드' })).toContain('이미 있어요');
    // 코드를 정하지 않으면 만든다
    const auto = create({ code: '' });
    expect(auto.codes[0]).toHaveLength(GIFT_CODE_LEN);
    expect(auto.grp).toBe(`code:${auto.codes[0]}`);
  });
});

describe('gift code operator page', () => {
  const req = (path: string, init: RequestInit = {}, token = TOKEN) => new Request(`http://x${path}`, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` } });
  const call = async (path: string, init: RequestInit = {}) => {
    const res = await adminFetch(req(path, init), game, TOKEN, new AdminGuard());
    return { status: res.status, body: await res.json() as Record<string, unknown> };
  };

  it('serves the page without data and needs the token for everything else', async () => {
    const page = await adminFetch(new Request('http://x/admin/gifts'), game, TOKEN, new AdminGuard());
    expect(page.status).toBe(200);
    expect(page.headers.get('Cache-Control')).toBe('no-store');
    const html = await page.text();
    expect(html).toContain('선물 코드');
    expect(html).not.toContain('WELCOME2027');
    expect((await adminFetch(new Request('http://x/admin/gifts'), game, undefined, new AdminGuard())).status).toBe(404);
    expect((await adminFetch(req('/admin/gifts.json', {}, 'wrong-token-wrong-token'), game, TOKEN, new AdminGuard())).status).toBe(401);
    expect((await adminFetch(req('/admin/gifts/create'), game, TOKEN, new AdminGuard())).status).toBe(405); // GET 으로 만들기
  });

  it('makes codes, lists them with use counts, shows the codes and stops them', async () => {
    const made = await call('/admin/gifts/create', { method: 'POST', body: JSON.stringify({ kind: 'single', count: 2, name: '운영자 묶음', title: '카드 선물', reward: { coins: 0, chars: ['ethi'] } }) });
    expect(made.status).toBe(200);
    expect(made.body.message).toContain('2개');
    const list = await call('/admin/gifts.json');
    const groups = list.body.groups as { grp: string; name: string; kind: string; reward: string; codes: number; uses: number }[];
    const g = groups.find((x) => x.name === '운영자 묶음')!;
    expect(g).toMatchObject({ kind: 'single', reward: '에띠', codes: 2, uses: 0 });
    expect((list.body.chars as unknown[]).length).toBe(10);
    expect((list.body.decos as unknown[]).length).toBeGreaterThan(50);
    const shared = groups.find((x) => x.name === 'WELCOME2027')!;
    expect(shared).toMatchObject({ kind: 'shared', reward: '300코인, 우니, 왕관', uses: 2 });
    const codes = await call(`/admin/gifts/codes.json?grp=${encodeURIComponent(g.grp)}`);
    expect((codes.body.codes as unknown[]).length).toBe(2);
    const off = await call('/admin/gifts/toggle', { method: 'POST', body: JSON.stringify({ grp: g.grp, active: false }) });
    expect(off.body.message).toContain('멈췄어요');
    const bad = await call('/admin/gifts/create', { method: 'POST', body: JSON.stringify({ kind: 'shared', title: '', reward: { coins: 1 } }) });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toContain('선물 이름');
  });
});
