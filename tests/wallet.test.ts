/**
 * 재화(코인·다이아): 꾸미기 값 두 가지, 선물 코드의 다이아, Google Play 결제 서명 확인, 결제 기록(한 번만), 서버 충전 흐름
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSign, generateKeyPairSync } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer } from 'ws';
import { GameServer } from '../server/game-server.ts';
import { PLAY_PACKAGE, parsePurchase, playLicenseKey, playVerifier } from '../server/play-billing.ts';
import { SqliteStore } from '../server/sqlite.ts';
import { MemoryStore, type ProfileStore } from '../server/store.ts';
import { DECOS, buyDeco, decoGems } from '../src/shared/deco.ts';
import { cleanGiftReward, giftText, giveGift } from '../src/shared/gift.ts';
import { newProfile, repairProfile, type Profile } from '../src/shared/progression.ts';
import { GEM_PACKS, gemPack, gemPriceOf, packGems, pay } from '../src/shared/wallet.ts';
import { Client as WsClient } from './helpers/ws-client.ts';

const fresh = (coins = 5000, gems = 0): Profile => ({ ...newProfile('p1', '나', 0), coins, gems });

describe('wallet rules', () => {
  it('prices decos in gems at a tenth of the coin price, rounded up', () => {
    expect(gemPriceOf(300)).toBe(30);
    expect(gemPriceOf(1250)).toBe(125);
    expect(gemPriceOf(1)).toBe(1);
    expect(decoGems('crown')).toBe(Math.ceil(DECOS.crown.price / 10));
  });

  it('pays with coins or gems and refuses when short', () => {
    expect(pay(fresh(100, 0), 100, 'coins')).toMatchObject({ coins: 0, gems: 0 });
    expect(pay(fresh(99, 0), 100, 'coins')).toBeNull();
    expect(pay(fresh(0, 10), 100, 'gems')).toMatchObject({ coins: 0, gems: 0 });
    expect(pay(fresh(0, 9), 100, 'gems')).toBeNull();
  });

  it('buys a deco with gems without touching coins', () => {
    const p = fresh(0, 200);
    const r = buyDeco(p, 'crown', 'dao', 'gems');
    if (!r.ok) throw new Error(r.error);
    expect(r.profile.gems).toBe(200 - decoGems('crown'));
    expect(r.profile.coins).toBe(0);
    expect(r.profile.decos).toContain('crown');
    expect(r.profile.wear.dao?.head).toBe('crown');
    expect(buyDeco(fresh(0, 10), 'crown', 'dao', 'gems')).toEqual({ ok: false, error: '다이아가 부족합니다' });
    expect(buyDeco(fresh(), 'crown', 'dao', 'cash')).toEqual({ ok: false, error: '값을 치를 방법을 골라 주세요' });
    // 예전 앱(pay 없음)은 코인
    const c = buyDeco(fresh(5000, 500), 'crown', 'dao');
    if (!c.ok) throw new Error(c.error);
    expect([c.profile.coins, c.profile.gems]).toEqual([5000 - DECOS.crown.price, 500]);
  });

  it('keeps gems through repair and gives old profiles zero', () => {
    const old = { ...fresh() } as Partial<Profile>;
    delete old.gems;
    expect(repairProfile(old as Profile).gems).toBe(0);
    expect(repairProfile({ ...fresh(), gems: 123.7 }).gems).toBe(123);
    expect(repairProfile({ ...fresh(), gems: -5 }).gems).toBe(0);
    expect(newProfile('x', 'y', 0).gems).toBe(0);
  });

  it('has sane packs: unknown ids are refused and bigger packs give more per won', () => {
    expect(gemPack('gems_60')).toBe(GEM_PACKS[0]);
    expect(gemPack('nope')).toBeUndefined();
    expect(gemPack('toString')).toBeUndefined();
    for (let i = 1; i < GEM_PACKS.length; i++) {
      expect(packGems(GEM_PACKS[i]) / GEM_PACKS[i].won).toBeGreaterThan(packGems(GEM_PACKS[i - 1]) / GEM_PACKS[i - 1].won);
    }
  });

  it('lets gift codes give gems, and old rewards without gems still work', () => {
    const r = cleanGiftReward({ coins: 0, gems: 50 });
    expect(r).toEqual({ coins: 0, gems: 50, chars: [], decos: [] });
    expect(giftText(r!)).toBe('다이아 50개');
    expect(giveGift(fresh(0, 5), r!).profile.gems).toBe(55);
    expect(cleanGiftReward({ coins: 0, gems: -1 })).toBeNull();
    expect(cleanGiftReward({ coins: 0, gems: 10_001 })).toBeNull();
    const old = cleanGiftReward({ coins: 100 });
    expect(old).toEqual({ coins: 100, chars: [], decos: [] });
    expect(giveGift(fresh(0, 5), old!).profile.gems).toBe(5);
  });
});

// ── Google Play 결제 서명(시험용 키를 만들어 앱의 라이선스 키처럼 쓴다) ──
const pair = () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { license: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), privateKey };
};
const keys = pair();
const other = pair();
const sign = (data: string, key = keys.privateKey) => createSign('RSA-SHA1').update(data).sign(key, 'base64');
let seq = 0;
const purchaseJson = (o: Record<string, unknown> = {}) => JSON.stringify({
  orderId: `GPA.0000-0000-0000-${String(++seq).padStart(5, '0')}`, packageName: PLAY_PACKAGE, productId: 'gems_300',
  purchaseTime: 1_800_000_000_000, purchaseState: 0, purchaseToken: `tok-${seq}-${'x'.repeat(40)}`, quantity: 1, acknowledged: false, ...o,
});

describe('play billing signature', () => {
  it('reads the license key from the environment', () => {
    expect(playLicenseKey({ PLAY_LICENSE_KEY: keys.license })).toBe(keys.license);
    expect(playLicenseKey({ PLAY_LICENSE_KEY: ` ${keys.license.slice(0, 50)}\n${keys.license.slice(50)} ` })).toBe(keys.license);
    expect(playLicenseKey({})).toBeNull();
    expect(playLicenseKey({ PLAY_LICENSE_KEY: 'hello' })).toBeNull();
  });

  it('accepts a correctly signed purchase and refuses tampered or foreign ones', async () => {
    const verify = playVerifier(keys.license);
    const data = purchaseJson({ obfuscatedAccountId: 'abc' });
    const ok = await verify(data, sign(data));
    expect(ok).toMatchObject({ packageName: PLAY_PACKAGE, productId: 'gems_300', purchaseState: 0, obfuscatedAccountId: 'abc', quantity: 1 });
    expect(await verify(data.replace('gems_300', 'gems_1800'), sign(data))).toBeNull();
    expect(await verify(data, sign(data, other.privateKey))).toBeNull();
    expect(await verify(data, 'not base64!')).toBeNull();
    expect(await verify('', sign(''))).toBeNull();
    expect(await playVerifier('MIIBroken')(data, sign(data))).toBeNull();
  });

  it('parses only purchases with the needed fields', () => {
    expect(parsePurchase('{}')).toBeNull();
    expect(parsePurchase('nope')).toBeNull();
    expect(parsePurchase(purchaseJson({ quantity: 500 }))?.quantity).toBe(99);
    expect(parsePurchase(purchaseJson({ quantity: undefined }))?.quantity).toBe(1);
  });
});

describe.each<[string, () => ProfileStore]>([
  ['memory', () => new MemoryStore()],
  ['sqlite', () => new SqliteStore(':memory:')],
])('purchase records (%s)', (_name, make) => {
  it('stores each purchase token once, lists new first, keeps records after account deletion and purges old ones', () => {
    const store = make();
    const [, p] = store.create(0);
    const row = (token: string, at: number) => ({ token, profile: p.id, product: 'gems_60', gems: 60, order: `GPA.${token}`, at });
    expect(store.addPurchase(row('a', 100))).toBe(true);
    expect(store.addPurchase(row('a', 200))).toBe(false);
    expect(store.addPurchase(row('b', 300))).toBe(true);
    expect(store.purchase('a')).toEqual(row('a', 100));
    expect(store.purchase('zz')).toBeNull();
    expect(store.purchasesOf(p.id, 10).map((r) => r.token)).toEqual(['b', 'a']);
    expect(store.purchasesOf(p.id, 1)).toHaveLength(1);
    store.delete(p.id);
    expect(store.purchase('a')?.profile).toBe(p.id); // 전자상거래법 보관
    expect(store.purgePurchases(200)).toBe(1);
    expect(store.purchase('a')).toBeNull();
    expect(store.purchase('b')).not.toBeNull();
    store.close();
  });
});

// ── 서버: 충전과 다이아로 사기 ──
let game: GameServer;
let off: GameServer;
let http: Server;
let http2: Server;
let url = '';
let url2 = '';

async function serve(g: GameServer): Promise<[Server, string]> {
  const h = createServer();
  g.attach(new WebSocketServer({ server: h, path: '/ws' }));
  await new Promise<void>((r) => h.listen(0, r));
  return [h, `ws://127.0.0.1:${(h.address() as AddressInfo).port}/ws`];
}

beforeAll(async () => {
  const opts = { animScale: 0, botThinkMs: 0, turnSeconds: 30, battleSeconds: 30, queueSeconds: 0.2, plazaMs: 50 };
  game = new GameServer({ ...opts, store: new MemoryStore(), play: playVerifier(keys.license) });
  off = new GameServer({ ...opts, store: new MemoryStore() });
  [http, url] = await serve(game);
  [http2, url2] = await serve(off);
});
afterAll(() => { game.close(); off.close(); http.close(); http2.close(); });

describe('gem top-up server', () => {
  it('grants gems once per purchase token, only to the account that paid', async () => {
    const a = new WsClient(url);
    const w = await a.hello();
    expect(w.pay).toBe(true);
    expect(w.profile.gems).toBe(0);
    const data = purchaseJson({ obfuscatedAccountId: w.uid });
    const token = JSON.parse(data).purchaseToken as string;
    a.send({ t: 'purchase', data, signature: sign(data) });
    const p = await a.wait('profile', (m) => m.profile.gems > 0);
    expect(p.profile.gems).toBe(330);
    expect(p.note).toBe('다이아 330개를 충전했어요');
    expect(await a.wait('purchase')).toEqual({ t: 'purchase', token, state: 'granted' });
    // 같은 결제를 다시 보내면(앱이 consume 전에 끊겼을 때) 넣지 않고 done
    a.send({ t: 'purchase', data, signature: sign(data) });
    expect((await a.wait('purchase')).state).toBe('done');

    // 다른 계정이 같은 결제를 보내면 받지 않는다
    const b = new WsClient(url);
    await b.hello();
    b.send({ t: 'purchase', data, signature: sign(data) });
    const rb = await b.wait('purchase');
    expect(rb.state).toBe('rejected');
    expect(rb.message).toContain('다른 계정');

    // 기록
    a.send({ t: 'purchases' });
    const list = await a.wait('purchases');
    expect(list.list).toHaveLength(1);
    expect(list.list[0]).toMatchObject({ product: 'gems_300', gems: 330 });
    expect(list.list[0].order).toMatch(/^GPA\./);

    // 다이아로 꾸미기 사기
    a.send({ t: 'buyDeco', id: 'crown', char: 'dao', pay: 'gems' });
    const bought = await a.wait('profile', (m) => m.profile.decos.includes('crown'));
    expect(bought.profile.gems).toBe(330 - decoGems('crown'));
    expect(bought.profile.coins).toBe(w.profile.coins);
    a.close();
    b.close();
  });

  it('waits on pending payments and refuses bad signatures and unknown products', async () => {
    const a = new WsClient(url);
    const w = await a.hello();
    const pending = purchaseJson({ obfuscatedAccountId: w.uid, purchaseState: 4 });
    a.send({ t: 'purchase', data: pending, signature: sign(pending) });
    expect((await a.wait('purchase')).state).toBe('pending');
    const bad = purchaseJson({ obfuscatedAccountId: w.uid });
    a.send({ t: 'purchase', data: bad, signature: sign(bad, other.privateKey) });
    expect(await a.wait('purchase')).toMatchObject({ state: 'rejected', message: '결제를 확인하지 못했어요' });
    const unknown = purchaseJson({ obfuscatedAccountId: w.uid, productId: 'gems_999999' });
    a.send({ t: 'purchase', data: unknown, signature: sign(unknown) });
    expect(await a.wait('purchase')).toMatchObject({ state: 'rejected', message: '모르는 상품이에요' });
    const foreignApp = purchaseJson({ obfuscatedAccountId: w.uid, packageName: 'com.other.app' });
    a.send({ t: 'purchase', data: foreignApp, signature: sign(foreignApp) });
    expect((await a.wait('purchase')).state).toBe('rejected');
    const noAccount = purchaseJson({});
    a.send({ t: 'purchase', data: noAccount, signature: sign(noAccount) });
    expect((await a.wait('purchase')).state).toBe('rejected');
    a.send({ t: 'buyDeco', id: 'crown', char: 'dao', pay: 'gems' });
    expect((await a.wait('error')).message).toBe('다이아가 부족합니다');
    a.send({ t: 'purchases' });
    expect((await a.wait('purchases')).list).toEqual([]);
    a.close();
  });

  it('tells the app top-up is not ready when the server has no license key', async () => {
    const a = new WsClient(url2);
    const w = await a.hello();
    expect(w.pay).toBe(false);
    const data = purchaseJson({ obfuscatedAccountId: w.uid });
    a.send({ t: 'purchase', data, signature: sign(data) });
    expect((await a.wait('purchase')).state).toBe('later');
    a.close();
  });
});
