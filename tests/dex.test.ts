import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer } from 'ws';
import { GameServer } from '../server/game-server.ts';
import { MemoryStore } from '../server/store.ts';
import { Client as WsClient } from './helpers/ws-client.ts';
import { BOND_IDS } from '../src/shared/bonds.ts';
import { DEX_BOND_COINS, DEX_CHAR_COINS, bondComplete, claimDex, dexRewards, repairDex } from '../src/shared/dex.ts';
import { newProfile, repairProfile, type Profile } from '../src/shared/progression.ts';

const fresh = (): Profile => newProfile('p1', '나', 0);
const ok = (r: ReturnType<typeof claimDex>) => { if (!r.ok) throw new Error(r.error); return r; };

describe('dex (도감)', () => {
  it('offers a first-meeting gift for each starter and the starters\' bonds', () => {
    const p = fresh();
    expect(p.dex).toEqual([]);
    const keys = dexRewards(p).map((r) => r.key);
    // 시작 팀 디지니·다오·배찌: 캐릭터 3 + 인연 '단짝'(다오·배찌) '가까운 친구'(다오·디지니)
    expect(keys).toEqual(['c:dao', 'c:bazzi', 'c:dizni', 'b:pals', 'b:close']);
    expect(dexRewards(p).reduce((s, r) => s + r.coins, 0)).toBe(3 * DEX_CHAR_COINS.common + 2 * DEX_BOND_COINS);
  });

  it('pays one gift once, then refuses it', () => {
    const p = fresh();
    const r = ok(claimDex(p, 'c:dao'));
    expect(r.profile.coins).toBe(p.coins + DEX_CHAR_COINS.common);
    expect(r.profile.dex).toEqual(['c:dao']);
    expect(r.note).toContain('다오');
    const again = claimDex(r.profile, 'c:dao');
    expect(again).toEqual({ ok: false, error: '이미 받은 선물이에요' });
  });

  it('refuses gifts that are not ready or unknown keys', () => {
    const p = fresh();
    expect(claimDex(p, 'c:ethi').ok).toBe(false); // 아직 못 만남
    expect(claimDex(p, 'b:tinker').ok).toBe(false); // 에띠·모스가 없음
    expect(claimDex(p, 'x:dao').ok).toBe(false);
    expect(claimDex(p, 42).ok).toBe(false);
  });

  it('claims everything with "all" and then has nothing left', () => {
    const p = fresh();
    const r = ok(claimDex(p, 'all'));
    expect(r.profile.coins).toBe(p.coins + 3 * DEX_CHAR_COINS.common + 2 * DEX_BOND_COINS);
    expect(r.profile.dex).toHaveLength(5);
    expect(r.note).toContain('5개');
    expect(claimDex(r.profile, 'all')).toEqual({ ok: false, error: '받을 선물이 없어요' });
    expect(dexRewards(r.profile)).toEqual([]);
  });

  it('pays by rarity and opens a bond when its last member arrives', () => {
    const p = { ...ok(claimDex(fresh(), 'all')).profile };
    p.chars = { ...p.chars, ethi: 1 };
    expect(dexRewards(p).map((r) => [r.key, r.coins])).toEqual([['c:ethi', DEX_CHAR_COINS.legend]]);
    expect(bondComplete(p, 'tinker')).toBe(false);
    p.chars = { ...p.chars, mos: 1 };
    expect(bondComplete(p, 'tinker')).toBe(true);
    expect(dexRewards(p).map((r) => [r.key, r.coins])).toEqual([['c:mos', DEX_CHAR_COINS.rare], ['c:ethi', DEX_CHAR_COINS.legend], ['b:tinker', DEX_BOND_COINS]]);
  });

  it('can pay out every gift exactly once for a full collection', () => {
    const p = fresh();
    p.chars = { dao: 1, bazzi: 1, dizni: 1, marid: 1, uni: 1, kephi: 1, sue: 1, mos: 1, ethi: 1, lodumani: 1 };
    const r = ok(claimDex(p, 'all'));
    expect(r.profile.dex).toHaveLength(10 + BOND_IDS.length);
    const sum = 4 * DEX_CHAR_COINS.common + 4 * DEX_CHAR_COINS.rare + 2 * DEX_CHAR_COINS.legend + BOND_IDS.length * DEX_BOND_COINS;
    expect(r.profile.coins - p.coins).toBe(sum);
  });

  it('repairs saved dex values and old profiles without dex', () => {
    expect(repairDex(['c:dao', 'c:dao', 'b:pals', 'c:nobody', 'b:x', 3, null])).toEqual(['c:dao', 'b:pals']);
    expect(repairDex(undefined)).toEqual([]);
    const old = { ...fresh() } as Partial<Profile>;
    delete old.dex;
    expect(repairProfile(old as Profile).dex).toEqual([]);
    const saved = ok(claimDex(fresh(), 'all')).profile;
    expect(repairProfile(JSON.parse(JSON.stringify(saved))).dex).toEqual(saved.dex);
  });
});

// ── 서버: dexClaim ──
let game: GameServer;
let http: Server;
let url = '';
class Client extends WsClient { constructor() { super(url); } }

beforeAll(async () => {
  game = new GameServer({ store: new MemoryStore(), animScale: 0, botThinkMs: 0, turnSeconds: 30, battleSeconds: 30, queueSeconds: 0.2, plazaMs: 50 });
  http = createServer();
  game.attach(new WebSocketServer({ server: http, path: '/ws' }));
  await new Promise<void>((r) => http.listen(0, r));
  url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws`;
});
afterAll(() => { game.close(); http.close(); });

describe('dex server', () => {
  it('pays a dex gift once and answers errors for the rest', async () => {
    const a = new Client();
    const w = await a.hello();
    a.send({ t: 'dexClaim', key: 'c:dao' });
    const p = await a.wait('profile', (m) => m.profile.dex.includes('c:dao'));
    expect(p.profile.coins).toBe(w.profile.coins + DEX_CHAR_COINS.common);
    a.send({ t: 'dexClaim', key: 'c:dao' });
    expect((await a.wait('error')).message).toBe('이미 받은 선물이에요');
    a.send({ t: 'dexClaim', key: 'all' });
    const all = await a.wait('profile', (m) => m.profile.dex.length === 5);
    expect(all.profile.coins).toBe(w.profile.coins + 3 * DEX_CHAR_COINS.common + 2 * DEX_BOND_COINS);
    a.close();
  });
});
