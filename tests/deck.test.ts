import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer } from 'ws';
import { GameServer } from '../server/game-server.ts';
import { MemoryStore } from '../server/store.ts';
import { DECK_SIZE, DEFAULT_DECK, deckList, type DeckCards } from '../src/shared/data.ts';
import { DECK_NAME_MAX, DECK_SLOTS, deckOf, defaultDecks, repairDecks, setDeck, useDeck } from '../src/shared/deck.ts';
import { newProfile, repairProfile, type Profile } from '../src/shared/progression.ts';
import { Client as WsClient } from './helpers/ws-client.ts';

const BATTLE: DeckCards = { potion: 3, shield: 3, devil: 2, star: 2, ginseng: 3, shoe: 2 };
const fresh = (): Profile => newProfile('p1', '나', 1);
const must = (r: ReturnType<typeof setDeck>) => { if (!r.ok) throw new Error(r.error); return r; };

describe('saved decks', () => {
  it('a new profile has three default decks and uses the first', () => {
    const p = fresh();
    expect(p.decks).toHaveLength(DECK_SLOTS);
    expect(p.decks.map((d) => d.name)).toEqual(['덱 1', '덱 2', '덱 3']);
    expect(p.deckSlot).toBe(0);
    expect(deckOf(p)).toEqual(deckList(DEFAULT_DECK));
  });

  it('saves a deck that follows the rules and uses it', () => {
    const r = must(setDeck(fresh(), 1, { ...BATTLE, owl: 0 }, '  전투 덱  '));
    expect(r.profile.decks[1]).toEqual({ name: '전투 덱', cards: BATTLE });
    expect(r.note).toContain('전투 덱');
    expect(deckOf(r.profile)).toEqual(deckList(DEFAULT_DECK)); // 아직 1번 칸
    const u = must(useDeck(r.profile, 1));
    expect(u.profile.deckSlot).toBe(1);
    expect(deckOf(u.profile)).toEqual(deckList(BATTLE));
    expect(deckOf(u.profile)).toHaveLength(DECK_SIZE);
    // 이름을 비우면 '덱 N', 길면 자른다, 이름을 안 주면 그대로
    expect(must(setDeck(fresh(), 2, BATTLE, '')).profile.decks[2].name).toBe('덱 3');
    expect(must(setDeck(fresh(), 0, BATTLE, '가나다라마바사아자차')).profile.decks[0].name).toHaveLength(DECK_NAME_MAX);
    expect(must(setDeck(r.profile, 1, DEFAULT_DECK)).profile.decks[1].name).toBe('전투 덱');
  });

  it('refuses broken decks and slots', () => {
    const p = fresh();
    expect(setDeck(p, 3, BATTLE)).toEqual({ ok: false, error: '없는 덱 칸입니다' });
    expect(setDeck(p, -1, BATTLE).ok).toBe(false);
    expect(setDeck(p, 0.5, BATTLE).ok).toBe(false);
    expect(setDeck(p, '0', BATTLE).ok).toBe(false);
    expect(setDeck(p, 0, { ...BATTLE, star: 3, shoe: 1 })).toEqual({ ok: false, error: '슈퍼스타은(는) 2장까지 넣을 수 있습니다' });
    expect(setDeck(p, 0, { ...BATTLE, shoe: 1 }).ok).toBe(false);
    expect(setDeck(p, 0, 'cards').ok).toBe(false);
    expect(useDeck(p, 5).ok).toBe(false);
  });

  it('repairs saved decks: missing slots, broken decks and slots', () => {
    const old = fresh() as Partial<Profile>;
    delete old.decks; delete old.deckSlot;
    expect(repairDecks(old)).toEqual({ decks: defaultDecks(), deckSlot: 0 });
    const r = repairDecks({ decks: [{ name: '  ', cards: { star: 15 } }, { name: '좋은 덱', cards: BATTLE }] as never, deckSlot: 7 });
    expect(r.deckSlot).toBe(0);
    expect(r.decks[0]).toEqual({ name: '덱 1', cards: DEFAULT_DECK });
    expect(r.decks[1]).toEqual({ name: '좋은 덱', cards: BATTLE });
    expect(r.decks[2]).toEqual(defaultDecks()[2]);
    const p = repairProfile(JSON.parse(JSON.stringify(must(useDeck(must(setDeck(fresh(), 2, BATTLE)).profile, 2)).profile)));
    expect(deckOf(p)).toEqual(deckList(BATTLE));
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

describe('deck server', () => {
  it('saves and picks a deck, and the match deals from it', async () => {
    const a = new Client();
    const w = await a.hello();
    expect(w.profile.decks).toHaveLength(DECK_SLOTS);
    a.send({ t: 'setDeck', slot: 2, cards: BATTLE, name: '전투' });
    const saved = await a.wait('profile');
    expect(saved.profile.decks[2]).toEqual({ name: '전투', cards: BATTLE });
    a.send({ t: 'setDeck', slot: 2, cards: { star: 15 } });
    expect((await a.wait('error')).message).toMatch(/2장까지/);
    a.send({ t: 'useDeck', slot: 2 });
    expect((await a.wait('profile')).profile.deckSlot).toBe(2);
    expect(store.byId(w.profile.id)?.deckSlot).toBe(2);
    a.send({ t: 'practice' });
    const st = await a.wait('start');
    const me = st.state.players[st.seat];
    expect(me.deck).toEqual(deckList(BATTLE));
    expect(me.pile).toBe(DECK_SIZE - me.hand.length);
    expect(me.hand.every((x) => x && (BATTLE[x] ?? 0) > 0)).toBe(true);
    for (const p of st.state.players) if (p.seat !== st.seat) { expect(p.deck).toEqual([]); expect(p.hand.every((x) => x === null)).toBe(true); }
    a.close();
  });
});
