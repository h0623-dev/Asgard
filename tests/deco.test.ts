import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer } from 'ws';
import { GameServer } from '../server/game-server.ts';
import { MemoryStore } from '../server/store.ts';
import { DECOS, DECO_IDS, bombOf, botLook, buyDeco, diceOf, lookOf, repairDecoState, wearDeco, type DecoKind } from '../src/shared/deco.ts';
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
    expect(p).toMatchObject({ decos: [], charDecos: {}, wear: {}, plate: null });
    expect(lookOf(p, p.team)).toEqual({});
  });

  it('buys for one character only; another character has to buy it again', () => {
    const r = must(buyDeco(fresh(), 'crown', 'dizni'));
    expect(r.profile.coins).toBe(5000 - DECOS.crown.price);
    expect(r.profile.charDecos).toEqual({ dizni: ['crown'] });
    expect(r.profile.decos).toEqual([]);
    expect(r.profile.wear).toEqual({ dizni: { head: 'crown' } });
    expect(r.note).toBe("'왕관'을(를) 사서 디지니에게 입혔어요");
    // 다오는 아직 없다: 입을 수 없고, 사려면 값을 다시 낸다
    expect(wearDeco(r.profile, 'head', 'crown', 'dao')).toEqual({ ok: false, error: '다오에게 아직 없는 꾸미기입니다' });
    const dao = must(buyDeco(r.profile, 'crown', 'dao'));
    expect(dao.profile.coins).toBe(5000 - DECOS.crown.price * 2);
    expect(dao.profile.charDecos).toEqual({ dizni: ['crown'], dao: ['crown'] });
    expect(buyDeco(dao.profile, 'crown', 'dizni')).toEqual({ ok: false, error: '디지니에게 이미 있는 꾸미기입니다' });
    // 물풍선·주사위도 캐릭터마다
    const b = must(buyDeco(dao.profile, 'bomb_fire', 'dizni'));
    expect(b.profile.wear.dizni).toEqual({ head: 'crown', bomb: 'bomb_fire' });
    expect(b.profile.wear.dao).toEqual({ head: 'crown' });
    expect(b.note).toBe("'불꽃 물풍선'을(를) 사서 디지니에게 줬어요");
    // 이름표는 계정에 하나
    const pl = must(buyDeco(b.profile, 'plate_gold'));
    expect(pl.profile.decos).toEqual(['plate_gold']);
    expect(pl.profile.plate).toBe('plate_gold');
    expect(pl.note).toBe("'황금 반짝이'을(를) 샀어요");
    expect(buyDeco(pl.profile, 'plate_gold', 'dao')).toEqual({ ok: false, error: '이미 가진 꾸미기입니다' });
  });

  it('refuses unknown, no character and too expensive', () => {
    const p = must(buyDeco(fresh(), 'crown', 'dizni')).profile;
    expect(buyDeco(p, 'crown')).toEqual({ ok: false, error: '꾸미기를 줄 캐릭터를 골라 주세요' });
    expect(buyDeco(p, 'bomb_fire')).toEqual({ ok: false, error: '꾸미기를 줄 캐릭터를 골라 주세요' });
    expect(buyDeco(p, 'crown', 'kephi')).toEqual({ ok: false, error: '꾸미기를 줄 캐릭터를 골라 주세요' }); // 가지지 않은 캐릭터
    expect(buyDeco(p, 'nope', 'dizni')).toEqual({ ok: false, error: '없는 꾸미기입니다' });
    expect(buyDeco(p, 'toString', 'dizni')).toEqual({ ok: false, error: '없는 꾸미기입니다' });
    expect(buyDeco(fresh(299), 'heart_glasses', 'dao')).toEqual({ ok: false, error: '코인이 부족합니다' });
    expect(buyDeco(fresh(300), 'heart_glasses', 'dao').ok).toBe(true);
  });

  it('wears, swaps and takes off; one per part', () => {
    let p = must(buyDeco(fresh(), 'crown', 'dizni')).profile;
    p = must(buyDeco(p, 'santa_hat', 'dizni')).profile;
    p = must(buyDeco(p, 'angel_wings', 'dizni')).profile;
    p = must(buyDeco(p, 'crown', 'dao')).profile;
    p = must(wearDeco(p, 'head', 'santa_hat', 'dizni')).profile;
    p = must(wearDeco(p, 'back', 'angel_wings', 'dizni')).profile;
    expect(p.wear).toEqual({ dizni: { head: 'santa_hat', back: 'angel_wings' }, dao: { head: 'crown' } });
    const off = must(wearDeco(p, 'head', null, 'dizni'));
    expect(off.profile.wear.dizni).toEqual({ back: 'angel_wings' });
    expect(off.note).toBe('디지니의 머리 장식을 벗겼어요');
    const bare = must(wearDeco(off.profile, 'back', null, 'dizni')).profile;
    expect(bare.wear).toEqual({ dao: { head: 'crown' } });
    expect(wearDeco(p, 'back', 'crown', 'dizni')).toEqual({ ok: false, error: '없는 꾸미기입니다' });
    expect(wearDeco(p, 'head', 'wizard_hat', 'dizni')).toEqual({ ok: false, error: '디지니에게 아직 없는 꾸미기입니다' });
    expect(wearDeco(p, 'back', 'angel_wings', 'dao')).toEqual({ ok: false, error: '다오에게 아직 없는 꾸미기입니다' });
    expect(wearDeco(p, 'head', 'crown', 'kephi')).toEqual({ ok: false, error: '가지지 않은 캐릭터입니다' });
    expect(wearDeco(p, 'head', 'crown')).toEqual({ ok: false, error: '가지지 않은 캐릭터입니다' });
    expect(wearDeco(p, 'feet', null, 'dizni').ok).toBe(false);
  });

  it('switches the balloon of each character and back to the default', () => {
    let p = must(buyDeco(fresh(), 'bomb_fire', 'dizni')).profile;
    p = must(buyDeco(p, 'bomb_duck', 'dizni')).profile;
    expect(p.wear.dizni?.bomb).toBe('bomb_duck');
    const fire = must(wearDeco(p, 'bomb', 'bomb_fire', 'dizni'));
    expect(fire.profile.wear.dizni?.bomb).toBe('bomb_fire');
    expect(fire.note).toBe("디지니의 물풍선을 '불꽃 물풍선'(으)로 바꿨어요");
    const def = must(wearDeco(fire.profile, 'bomb', null, 'dizni'));
    expect(def.profile.wear.dizni).toBeUndefined();
    expect(def.note).toBe('디지니의 물풍선을 기본으로 바꿨어요');
    expect(wearDeco(p, 'bomb', 'bomb_fire', 'dao')).toEqual({ ok: false, error: '다오에게 아직 없는 꾸미기입니다' });
    expect(wearDeco(p, 'bomb', 'bomb_fire')).toEqual({ ok: false, error: '가지지 않은 캐릭터입니다' });
    expect(wearDeco(p, 'plate', 'bomb_fire').ok).toBe(false);
  });

  it('switches dice per character; the board uses the lead, a battle the fighter', () => {
    let p = must(buyDeco(fresh(), 'dice_duck', 'dizni')).profile;
    expect(p.wear.dizni?.dice).toBe('dice_duck');
    expect(p.coins).toBe(5000 - DECOS.dice_duck.price);
    p = must(buyDeco(p, 'dice_skull', 'dizni')).profile;
    p = must(buyDeco(p, 'bomb_fire', 'dao')).profile;
    const back = must(wearDeco(p, 'dice', 'dice_duck', 'dizni'));
    expect(back.note).toBe("디지니의 주사위를 '오리 주사위'(으)로 바꿨어요");
    const look = lookOf(back.profile, ['dizni', 'dao']);
    expect(look).toEqual({ wear: { dizni: { dice: 'dice_duck' }, dao: { bomb: 'bomb_fire' } }, dice: 'dice_duck' });
    // 대표 캐릭터가 다오면 판 위 물풍선은 다오의 것, 주사위는 기본
    expect(lookOf(back.profile, ['dao', 'dizni'])).toMatchObject({ bomb: 'bomb_fire' });
    expect(lookOf(back.profile, ['dao', 'dizni']).dice).toBeUndefined();
    expect([diceOf(look, 'dizni'), diceOf(look, 'dao'), bombOf(look, 'dizni'), bombOf(look, 'dao')]).toEqual(['dice_duck', null, null, 'bomb_fire']);
    const def = must(wearDeco(p, 'dice', null, 'dizni'));
    expect(def.profile.wear.dizni).toBeUndefined();
    expect(def.note).toBe('디지니의 주사위를 기본으로 바꿨어요');
    expect(wearDeco(p, 'dice', 'bomb_duck', 'dizni').ok).toBe(false);
    expect(wearDeco(p, 'bomb', 'dice_duck', 'dizni').ok).toBe(false);
    expect(wearDeco(fresh(), 'dice', 'dice_apple', 'dizni')).toEqual({ ok: false, error: '디지니에게 아직 없는 꾸미기입니다' });
  });

  it('shows only the chars in the match', () => {
    let p = must(buyDeco(fresh(), 'crown', 'dizni')).profile;
    p = must(buyDeco(p, 'lollipop', 'dao')).profile;
    p = must(buyDeco(p, 'plate_gold')).profile;
    expect(lookOf(p, ['dizni', 'bazzi'])).toEqual({ wear: { dizni: { head: 'crown' } }, plate: 'plate_gold' });
  });

  it('repairs saved values', () => {
    const p = {
      ...fresh(),
      decos: ['plate_gold', 'crown', 'nope'],
      charDecos: { dizni: ['crown', 'crown', 'plate_gold', 'nope', 'dice_sun'], kephi: ['crown'], dao: 'x' },
      wear: { dizni: { head: 'crown', back: 'crown', hand: 'lollipop', dice: 'dice_sun', bomb: 'bomb_fire' }, kephi: { head: 'crown' }, dao: 'x' },
      plate: 'plate_gold',
    } as unknown as Profile;
    expect(repairDecoState(p)).toEqual({ decos: ['plate_gold'], charDecos: { dizni: ['crown', 'dice_sun'] }, wear: { dizni: { head: 'crown', dice: 'dice_sun' } }, plate: 'plate_gold' });
    expect(repairDecoState({ ...p, plate: 'crown' } as unknown as Profile).plate).toBeNull();
    const old = { ...fresh() } as Partial<Profile>;
    delete old.decos; delete old.charDecos; delete old.wear; delete old.plate;
    expect(repairProfile(old as Profile)).toMatchObject({ decos: [], charDecos: {}, wear: {}, plate: null });
  });

  it('moves decos bought before they were per character: to the wearers, else to the lead', () => {
    // 2026-12-18 전 저장: 계정에 산 꾸미기, 계정에 하나인 물풍선·주사위
    const old = {
      ...fresh(), team: ['dao', 'dizni', 'bazzi'],
      decos: ['crown', 'santa_hat', 'angel_wings', 'bomb_fire', 'bomb_duck', 'dice_sun', 'plate_gold'],
      wear: { dizni: { head: 'crown' }, dao: { head: 'crown', back: 'angel_wings' } },
      bomb: 'bomb_fire', dice: 'dice_sun', plate: 'plate_gold',
    } as unknown as Profile;
    delete (old as Partial<Profile>).charDecos;
    const moved = repairDecoState(old);
    expect(moved).toEqual({
      decos: ['plate_gold'],
      charDecos: { dizni: ['crown'], dao: ['crown', 'santa_hat', 'angel_wings', 'bomb_fire', 'bomb_duck', 'dice_sun'] },
      wear: { dizni: { head: 'crown' }, dao: { head: 'crown', back: 'angel_wings', bomb: 'bomb_fire', dice: 'dice_sun' } },
      plate: 'plate_gold',
    });
    // 한 번 옮긴 뒤에는 그대로
    expect(repairDecoState({ ...old, ...moved })).toEqual(moved);
    // 프로필 전체 바로잡기에서도
    const prof = repairProfile(old);
    expect(prof.charDecos).toEqual(moved.charDecos);
    expect((prof as unknown as Record<string, unknown>).bomb).toBeUndefined();
  });

  it('bots wear random things of the right kind on each character', () => {
    let k = 0;
    const seq = [0, 1, 0, 0, 2, 0, 3, 5];
    const look = botLook((n) => seq[k++ % seq.length] % n, ['dao', 'bazzi']);
    for (const [c, w] of Object.entries(look.wear ?? {})) {
      expect(['dao', 'bazzi']).toContain(c);
      for (const [kind, id] of Object.entries(w)) expect(DECOS[id].kind).toBe(kind);
    }
    expect(look.bomb).toBe(look.wear?.dao?.bomb);
    expect(look.dice).toBe(look.wear?.dao?.dice);
    // 늘 0 이 나오면 모두 고른다(물풍선·주사위 포함)
    const all = botLook(() => 0, ['dao']);
    expect(DECOS[all.bomb!].kind).toBe('bomb');
    expect(DECOS[all.dice!].kind).toBe('dice');
    expect(Object.keys(all.wear!.dao!).sort()).toEqual(['back', 'bomb', 'dice', 'hand', 'head']);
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
  game = new GameServer({ store, animScale: 0, botThinkMs: 0, turnSeconds: 30, queueSeconds: 0.2, plazaMs: 50 });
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
    expect((await a.wait('error')).message).toBe('꾸미기를 줄 캐릭터를 골라 주세요');
    a.send({ t: 'buyDeco', id: 'crown', char: 'dizni' });
    expect((await a.wait('error')).message).toBe('디지니에게 이미 있는 꾸미기입니다');
    a.send({ t: 'buyDeco', id: 'bomb_fire', char: 'dizni' });
    await a.wait('profile');
    a.send({ t: 'buyDeco', id: 'plate_gold' });
    await a.wait('profile');
    a.send({ t: 'buyDeco', id: 'dice_frog', char: 'dizni' });
    expect((await a.wait('profile')).profile.wear.dizni?.dice).toBe('dice_frog');
    a.send({ t: 'buyDeco', id: 'dice_frog', char: 'dao' });
    expect((await a.wait('profile')).profile.charDecos.dao).toEqual(['dice_frog']);
    a.send({ t: 'wearDeco', kind: 'head', id: 'crown', char: 'dao' });
    expect((await a.wait('error')).message).toBe('다오에게 아직 없는 꾸미기입니다');
    a.send({ t: 'wearDeco', kind: 'back', id: 'crown', char: 'dizni' });
    expect((await a.wait('error')).message).toBe('없는 꾸미기입니다');
    a.send({ t: 'wearDeco', kind: 'head', id: 'crown', char: 'kephi' });
    expect((await a.wait('error')).message).toBe('가지지 않은 캐릭터입니다');
    expect(store.byId(w.profile.id)).toMatchObject({ decos: ['plate_gold'], charDecos: { dizni: ['crown', 'bomb_fire', 'dice_frog'], dao: ['dice_frog'] }, plate: 'plate_gold' });

    a.send({ t: 'plaza', open: true });
    const pz = await a.wait('plaza');
    expect(pz.users.find((u) => u.name === w.profile.name)?.plate).toBe('plate_gold');
    a.send({ t: 'plaza', open: false });

    a.send({ t: 'practice' });
    const st = await a.wait('start');
    expect(st.seats[st.seat].look).toEqual({ wear: { dizni: { head: 'crown', bomb: 'bomb_fire', dice: 'dice_frog' }, dao: { dice: 'dice_frog' } }, bomb: 'bomb_fire', dice: 'dice_frog', plate: 'plate_gold' });
    for (const s of st.seats) {
      for (const w2 of Object.values(s.look?.wear ?? {})) for (const [part, id] of Object.entries(w2)) expect(DECOS[id].kind).toBe(part);
    }
    a.close();
  });
});
