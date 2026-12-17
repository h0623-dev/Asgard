import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer } from 'ws';
import { GameServer } from '../server/game-server.ts';
import { MemoryStore } from '../server/store.ts';
import { DECOS, DECO_IDS, botLook, buyDeco, lookOf, repairDecoState, wearDeco, type DecoKind } from '../src/shared/deco.ts';
import { newProfile, repairProfile, type Profile } from '../src/shared/progression.ts';
import { Client as WsClient } from './helpers/ws-client.ts';

const fresh = (coins = 5000): Profile => ({ ...newProfile('p1', '나', 1), coins });
const must = (r: ReturnType<typeof buyDeco>) => { if (!r.ok) throw new Error(r.error); return r; };

describe('deco catalog', () => {
  it('has the same ids and parts as the asset pipeline', () => {
    const py = readFileSync(new URL('../scripts/boomhill/build_assets.py', import.meta.url), 'utf8');
    const table = (name: string) => {
      const body = py.match(new RegExp(`^${name} = \\{([\\s\\S]*?)^\\}`, 'm'))?.[1] ?? '';
      return Object.fromEntries([...body.matchAll(/'([a-z_]+)': '([A-Za-z0-9_]+)'/g)].map((m) => [m[1], m[2]]));
    };
    const want: Record<string, DecoKind> = {};
    for (const [id, code] of Object.entries(table('DECO_WEAR'))) want[id] = ({ A: 'head', E: 'back', G: 'hand' } as const)[code[0] as 'A' | 'E' | 'G'];
    for (const id of Object.keys(table('DECO_BOMB'))) want[id] = 'bomb';
    for (const id of Object.keys(table('DECO_PLATE'))) want[id] = 'plate';
    // 주사위는 같은 이름의 물풍선 무늬
    const dice = table('DECO_DICE');
    expect(Object.keys(dice).length).toBe(Object.keys(table('DECO_BOMB')).length);
    for (const [id, bomb] of Object.entries(dice)) {
      want[id] = 'dice';
      const b = DECOS[bomb as keyof typeof DECOS];
      expect(b.kind).toBe('bomb');
      expect(DECOS[id as keyof typeof DECOS].name.replace(/ 주사위$/, '')).toBe(b.name.replace(/ 물풍선$/, ''));
    }
    expect(Object.keys(want).length).toBeGreaterThan(50);
    expect(Object.fromEntries(DECO_IDS.map((id) => [id, DECOS[id].kind]))).toEqual(want);
    for (const id of DECO_IDS) expect(DECOS[id].price).toBeGreaterThan(0);
  });
});

describe('buying and wearing', () => {
  it('a new profile owns nothing and wears nothing', () => {
    const p = newProfile('p1', '나', 1);
    expect(p).toMatchObject({ decos: [], wear: {}, bomb: null, dice: null, plate: null });
    expect(lookOf(p, p.team)).toEqual({});
  });

  it('buys with coins and puts it on right away', () => {
    const r = must(buyDeco(fresh(), 'crown', 'dizni'));
    expect(r.profile.coins).toBe(5000 - DECOS.crown.price);
    expect(r.profile.decos).toEqual(['crown']);
    expect(r.profile.wear).toEqual({ dizni: { head: 'crown' } });
    expect(r.note).toBe("'왕관'을(를) 사서 디지니에게 입혔어요");
    const b = must(buyDeco(r.profile, 'bomb_fire'));
    expect(b.profile.bomb).toBe('bomb_fire');
    const pl = must(buyDeco(b.profile, 'plate_gold'));
    expect(pl.profile.plate).toBe('plate_gold');
    expect(pl.note).toBe("'황금 반짝이'을(를) 샀어요");
    // 장식인데 캐릭터를 주지 않으면 사기만 한다
    const only = must(buyDeco(fresh(), 'angel_wings'));
    expect(only.profile.decos).toEqual(['angel_wings']);
    expect(only.profile.wear).toEqual({});
  });

  it('refuses unknown, owned and too expensive', () => {
    const p = must(buyDeco(fresh(), 'crown', 'dizni')).profile;
    expect(buyDeco(p, 'crown')).toEqual({ ok: false, error: '이미 가진 꾸미기입니다' });
    expect(buyDeco(p, 'nope')).toEqual({ ok: false, error: '없는 꾸미기입니다' });
    expect(buyDeco(p, 'toString')).toEqual({ ok: false, error: '없는 꾸미기입니다' });
    expect(buyDeco(fresh(299), 'heart_glasses')).toEqual({ ok: false, error: '코인이 부족합니다' });
    expect(buyDeco(fresh(300), 'heart_glasses').ok).toBe(true);
  });

  it('wears, swaps and takes off; one per part', () => {
    let p = must(buyDeco(fresh(), 'crown', 'dizni')).profile;
    p = must(buyDeco(p, 'santa_hat')).profile;
    p = must(buyDeco(p, 'angel_wings')).profile;
    p = must(wearDeco(p, 'head', 'santa_hat', 'dizni')).profile;
    p = must(wearDeco(p, 'back', 'angel_wings', 'dizni')).profile;
    p = must(wearDeco(p, 'head', 'crown', 'dao')).profile; // 같은 장식을 여러 캐릭터가
    expect(p.wear).toEqual({ dizni: { head: 'santa_hat', back: 'angel_wings' }, dao: { head: 'crown' } });
    const off = must(wearDeco(p, 'head', null, 'dizni'));
    expect(off.profile.wear.dizni).toEqual({ back: 'angel_wings' });
    expect(off.note).toBe('디지니의 머리 장식을 벗겼어요');
    const bare = must(wearDeco(off.profile, 'back', null, 'dizni')).profile;
    expect(bare.wear).toEqual({ dao: { head: 'crown' } });
    expect(wearDeco(p, 'back', 'crown', 'dizni')).toEqual({ ok: false, error: '없는 꾸미기입니다' });
    expect(wearDeco(p, 'head', 'wizard_hat', 'dizni')).toEqual({ ok: false, error: '아직 가지지 않은 꾸미기입니다' });
    expect(wearDeco(p, 'head', 'crown', 'kephi')).toEqual({ ok: false, error: '가지지 않은 캐릭터입니다' });
    expect(wearDeco(p, 'head', 'crown')).toEqual({ ok: false, error: '가지지 않은 캐릭터입니다' });
    expect(wearDeco(p, 'feet', null, 'dizni').ok).toBe(false);
  });

  it('switches balloon and nameplate, and back to the default', () => {
    let p = must(buyDeco(fresh(), 'bomb_fire')).profile;
    p = must(buyDeco(p, 'bomb_duck')).profile;
    expect(p.bomb).toBe('bomb_duck');
    p = must(wearDeco(p, 'bomb', 'bomb_fire')).profile;
    expect(p.bomb).toBe('bomb_fire');
    const def = must(wearDeco(p, 'bomb', null));
    expect(def.profile.bomb).toBeNull();
    expect(def.note).toBe('기본 물풍선으로 바꿨어요');
    expect(wearDeco(p, 'plate', 'bomb_fire').ok).toBe(false);
  });

  it('switches dice and back to the default; others see it', () => {
    let p = must(buyDeco(fresh(), 'dice_duck')).profile;
    expect(p.dice).toBe('dice_duck');
    expect(p.coins).toBe(5000 - DECOS.dice_duck.price);
    p = must(buyDeco(p, 'dice_skull')).profile;
    const back = must(wearDeco(p, 'dice', 'dice_duck'));
    expect(back.profile.dice).toBe('dice_duck');
    expect(back.note).toBe("이제 '오리 주사위'을(를) 굴려요");
    expect(lookOf(back.profile, ['dizni'])).toEqual({ dice: 'dice_duck' });
    const def = must(wearDeco(p, 'dice', null));
    expect(def.profile.dice).toBeNull();
    expect(def.note).toBe('기본 주사위로 바꿨어요');
    expect(wearDeco(p, 'dice', 'bomb_duck').ok).toBe(false);
    expect(wearDeco(p, 'bomb', 'dice_duck').ok).toBe(false);
    expect(wearDeco(fresh(), 'dice', 'dice_apple')).toEqual({ ok: false, error: '아직 가지지 않은 꾸미기입니다' });
  });

  it('shows only the chars in the match', () => {
    let p = must(buyDeco(fresh(), 'crown', 'dizni')).profile;
    p = must(buyDeco(p, 'lollipop', 'dao')).profile;
    p = must(buyDeco(p, 'plate_gold')).profile;
    expect(lookOf(p, ['dizni', 'bazzi'])).toEqual({ wear: { dizni: { head: 'crown' } }, plate: 'plate_gold' });
  });

  it('repairs saved values', () => {
    const p = { ...fresh(), decos: ['crown', 'crown', 'nope', 'bomb_fire', 'plate_gold', 'dice_sun'], wear: { dizni: { head: 'crown', back: 'crown', hand: 'lollipop' }, kephi: { head: 'crown' }, dao: 'x' }, bomb: 'plate_gold', dice: 'dice_sun', plate: 'plate_gold' } as unknown as Profile;
    expect(repairDecoState(p)).toEqual({ decos: ['crown', 'bomb_fire', 'plate_gold', 'dice_sun'], wear: { dizni: { head: 'crown' } }, bomb: null, dice: 'dice_sun', plate: 'plate_gold' });
    expect(repairDecoState({ ...p, dice: 'dice_fire' } as unknown as Profile).dice).toBeNull(); // 가지지 않은 주사위
    expect(repairDecoState({ ...p, dice: 'bomb_fire' } as unknown as Profile).dice).toBeNull(); // 주사위가 아님
    const old = { ...fresh() } as Partial<Profile>;
    delete old.decos; delete old.wear; delete old.bomb; delete old.dice; delete old.plate;
    expect(repairProfile(old as Profile)).toMatchObject({ decos: [], wear: {}, bomb: null, dice: null, plate: null });
  });

  it('bots wear random things of the right part', () => {
    let k = 0;
    const seq = [0, 1, 0, 0, 2, 0, 3, 5];
    const look = botLook((n) => seq[k++ % seq.length] % n, ['dao', 'bazzi']);
    for (const [c, w] of Object.entries(look.wear ?? {})) {
      expect(['dao', 'bazzi']).toContain(c);
      for (const [part, id] of Object.entries(w)) expect(DECOS[id].kind).toBe(part);
    }
    if (look.bomb) expect(DECOS[look.bomb].kind).toBe('bomb');
    if (look.dice) expect(DECOS[look.dice].kind).toBe('dice');
    // 늘 0 이 나오면 모두 고른다(물풍선·주사위 포함)
    const all = botLook(() => 0, ['dao']);
    expect(DECOS[all.bomb!].kind).toBe('bomb');
    expect(DECOS[all.dice!].kind).toBe('dice');
    expect(look.plate).toBeUndefined();
    expect(botLook(() => 1, ['dao'])).toEqual({});
  });
});

let http: Server;
let game: GameServer;
let store: MemoryStore;
let url = '';
class Client extends WsClient { constructor() { super(url); } }

beforeAll(async () => {
  store = new MemoryStore();
  game = new GameServer({ store, animScale: 0, botThinkMs: 0, turnSeconds: 30, battleSeconds: 30, queueSeconds: 0.2, plazaMs: 50 });
  http = createServer();
  game.attach(new WebSocketServer({ server: http, path: '/ws' }));
  await new Promise<void>((r) => http.listen(0, r));
  url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws`;
});
afterAll(() => { game.close(); http.close(); });

describe('deco server', () => {
  it('buys, wears and shows the look in a match and the plaza', async () => {
    const first = new Client();
    const w0 = await first.hello();
    first.close();
    await new Promise((r) => setTimeout(r, 150));
    store.save({ ...store.byId(w0.profile.id)!, coins: 5000 });
    const a = new Client();
    const w = await a.hello(w0.token);
    expect(w.profile.coins).toBe(5000);

    a.send({ t: 'buyDeco', id: 'crown', char: 'dizni' });
    const b1 = await a.wait('profile');
    expect(b1.profile.wear).toEqual({ dizni: { head: 'crown' } });
    expect(b1.profile.coins).toBe(5000 - DECOS.crown.price);
    a.send({ t: 'buyDeco', id: 'crown' });
    expect((await a.wait('error')).message).toBe('이미 가진 꾸미기입니다');
    a.send({ t: 'buyDeco', id: 'bomb_fire' });
    await a.wait('profile');
    a.send({ t: 'buyDeco', id: 'plate_gold' });
    await a.wait('profile');
    a.send({ t: 'buyDeco', id: 'dice_frog' });
    expect((await a.wait('profile')).profile.dice).toBe('dice_frog');
    a.send({ t: 'wearDeco', kind: 'back', id: 'crown', char: 'dizni' });
    expect((await a.wait('error')).message).toBe('없는 꾸미기입니다');
    a.send({ t: 'wearDeco', kind: 'head', id: 'crown', char: 'kephi' });
    expect((await a.wait('error')).message).toBe('가지지 않은 캐릭터입니다');
    expect(store.byId(w.profile.id)).toMatchObject({ decos: ['crown', 'bomb_fire', 'plate_gold', 'dice_frog'], bomb: 'bomb_fire', dice: 'dice_frog', plate: 'plate_gold' });

    a.send({ t: 'plaza', open: true });
    const pz = await a.wait('plaza');
    expect(pz.users.find((u) => u.name === w.profile.name)?.plate).toBe('plate_gold');
    a.send({ t: 'plaza', open: false });

    a.send({ t: 'practice' });
    const st = await a.wait('start');
    expect(st.seats[st.seat].look).toEqual({ wear: { dizni: { head: 'crown' } }, bomb: 'bomb_fire', dice: 'dice_frog', plate: 'plate_gold' });
    for (const s of st.seats) {
      for (const w2 of Object.values(s.look?.wear ?? {})) for (const [part, id] of Object.entries(w2)) expect(DECOS[id].kind).toBe(part);
    }
    a.close();
  });
});
