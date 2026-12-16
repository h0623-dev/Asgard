import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer } from 'ws';
import { GameServer } from '../server/game-server.ts';
import { MemoryStore } from '../server/store.ts';
import { TutorialMatch, TUTORIAL_SCRIPT, type CoachStep } from '../src/net/tutorial-match.ts';
import { BOARDS } from '../src/shared/data.ts';
import { newProfile, repairProfile } from '../src/shared/progression.ts';
import type { ServerMsg } from '../src/shared/protocol.ts';
import { act, type GameEvent, type GameView } from '../src/shared/rules.ts';
import { TUTORIAL_COINS, TUTORIAL_FOE_TILE, completeTutorial, rigAct, tutorialGame } from '../src/shared/tutorial.ts';
import { Client as WsClient } from './helpers/ws-client.ts';

const tick = () => new Promise((r) => setTimeout(r, 0));

/** 판 화면과 안내 말풍선 대신: 연출이 끝났다고 알리고, 설명은 넘기고, 행동은 정해진 대로 한다 */
async function playThrough(name = '나') {
  const msgs: ServerMsg[] = [];
  const tm = new TutorialMatch({ ...newProfile('p1', name, 1) }, (m) => msgs.push(m));
  const steps: CoachStep[] = [];
  let done = 0;
  tm.onStep = (s) => { if (s) steps.push(s); };
  tm.onDone = () => { done++; };
  await tick();
  for (let guard = 0; guard < 60 && !done; guard++) {
    tm.idle();
    const st = tm.current();
    if (!st) continue;
    if (st.k === 'say') tm.ack();
    else if (st.k === 'do') tm.handle({ t: 'act', a: tm.hintAction()! });
  }
  const events = msgs.flatMap((m) => (m.t === 'events' ? m.events : []));
  const last = [...msgs].reverse().find((m) => m.t === 'events') as Extract<ServerMsg, { t: 'events' }>;
  return { tm, msgs, steps, done, events, view: last.state };
}

describe('tutorial board', () => {
  it('starts on the village board with the foe a few tiles ahead', () => {
    const s = tutorialGame('나');
    const b = BOARDS[s.board];
    expect(s.board).toBe('village');
    expect(s.players.map((p) => p.tile)).toEqual([b.start, TUTORIAL_FOE_TILE]);
    // 흐름이 기대는 칸: 2·7 선물 상자, 5 빈 길(상대가 서는 곳)
    expect([2, 5, 7].map((id) => b.tiles[id].type)).toEqual(['item', 'plain', 'item']);
    expect(s.players[0].hand).toEqual(['shoe']);
    expect(s.players[1].hand).toEqual([]);
  });

  it('rigs dice without changing the rules', () => {
    const s = tutorialGame('나');
    const r = rigAct(s, 0, { t: 'roll' }, (ev) => ev.some((e) => e.e === 'roll' && e.total === 6));
    expect(r.ok && r.events.find((e) => e.e === 'roll')).toMatchObject({ total: 6 });
    // 같은 씨앗이면 규칙 그대로 같은 결과
    const again = tutorialGame('나');
    again.rng = 0;
    const plain = act(again, 0, { t: 'roll' });
    expect(plain.ok).toBe(true);
  });
});

describe('tutorial match', () => {
  it('plays the whole script: card tile, shoe, meeting, battle win', async () => {
    const { msgs, steps, done, events, view } = await playThrough();
    const start = msgs[0] as Extract<ServerMsg, { t: 'start' }>;
    expect(start).toMatchObject({ t: 'start', seat: 0, tutorial: true, timeLeft: 0 });
    expect(start.seats.map((x) => x.bot)).toEqual([false, true]);
    expect(done).toBe(1);
    expect(msgs.some((m) => m.t === 'error')).toBe(false);
    expect(msgs.some((m) => m.t === 'result')).toBe(false);

    const rolls = events.filter((e): e is Extract<GameEvent, { e: 'roll' }> => e.e === 'roll');
    expect(rolls.slice(0, 3).map((e) => [e.seat, e.total])).toEqual([[0, 2], [1, 2], [0, 5]]);
    expect(rolls[2].dice).toHaveLength(2);
    const draws = events.filter((e) => e.e === 'draw' && e.seat === 0).map((e) => (e as { item?: string }).item);
    expect(draws).toEqual(['star', 'ginseng']);
    expect(events.some((e) => e.e === 'item' && e.item === 'shoe')).toBe(true);
    expect(events.some((e) => e.e === 'meet' && e.foe === 1)).toBe(true);
    const battle = events.find((e) => e.e === 'battle') as Extract<GameEvent, { e: 'battle' }>;
    expect(battle.winner).toBe('a');
    expect(battle.a.pick).toEqual({ card: 'star' });
    expect(battle.b.damage).toBeGreaterThan(0);
    expect(battle.b.push).toBeGreaterThanOrEqual(2);

    const v = view as GameView;
    expect(v.phase).toBe('act');
    expect(v.turn).toBe(0);
    expect(v.players[0].tile).toBe(7);
    expect(v.players[0].hand).toEqual(['ginseng']);
    expect(v.players[1].out).toBe(false);
    expect(v.players[1].hp).toBeLessThan(v.players[1].maxHp);

    // 말풍선: 설명과 행동이 차례대로, 번호는 1부터 모두까지
    const shown = TUTORIAL_SCRIPT.filter((x) => x.k !== 'bot').length;
    expect(steps.map((s) => s.n)).toEqual(Array.from({ length: shown }, (_, i) => i + 1));
    expect(steps.at(-1)).toMatchObject({ k: 'end', n: shown, total: shown });
  });

  it('only accepts the action the guide asks for', async () => {
    const msgs: ServerMsg[] = [];
    const tm = new TutorialMatch(newProfile('p1', '나', 1), (m) => msgs.push(m));
    await tick();
    tm.idle();
    // 아직 설명 중: 굴리기는 안 된다
    tm.handle({ t: 'act', a: { t: 'roll' } });
    expect(msgs.at(-1)).toMatchObject({ t: 'error' });
    while (tm.current()?.k === 'say') tm.ack();
    expect(tm.current()?.k).toBe('do');
    // 카드를 쓰라는 게 아니다
    tm.handle({ t: 'act', a: { t: 'item', slot: 0 } });
    expect(msgs.at(-1)).toMatchObject({ t: 'error' });
    tm.handle({ t: 'act', a: { t: 'roll' } });
    expect(msgs.at(-1)).toMatchObject({ t: 'events' });
    // 연출이 끝나기 전에는 다음 안내가 없다
    expect(tm.current()).toBeNull();
    tm.idle();
    expect(tm.current()?.k).toBe('say');
  });

  it('leaving ends the match', async () => {
    const msgs: ServerMsg[] = [];
    const tm = new TutorialMatch(newProfile('p1', '나', 1), (m) => msgs.push(m));
    await tick();
    tm.handle({ t: 'leave' });
    expect(msgs.at(-1)).toEqual({ t: 'left' });
    tm.idle();
    expect(tm.current()).toBeNull();
  });
});

describe('tutorial reward', () => {
  it('pays once', () => {
    const p = newProfile('p1', '나', 1);
    expect(p.tutorial).toBe(false);
    const r = completeTutorial(p);
    expect(r.ok && r.profile).toMatchObject({ tutorial: true, coins: p.coins + TUTORIAL_COINS });
    const again = completeTutorial(r.ok ? r.profile : p);
    expect(again.ok && again.profile.coins).toBe(p.coins + TUTORIAL_COINS);
    expect(again.ok && again.note).toBeUndefined();
  });

  it('repairs old profiles without the flag', () => {
    const old = { ...newProfile('p1', '나', 1) } as Partial<ReturnType<typeof newProfile>>;
    delete old.tutorial;
    expect(repairProfile(old as ReturnType<typeof newProfile>).tutorial).toBe(false);
  });
});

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

describe('tutorial server', () => {
  it('gives the coins only the first time', async () => {
    const a = new Client();
    const w = await a.hello();
    expect(w.profile.tutorial).toBe(false);
    a.send({ t: 'tutorialDone' });
    const p = await a.wait('profile', (m) => m.profile.tutorial);
    expect(p.profile.coins).toBe(w.profile.coins + TUTORIAL_COINS);
    expect(p.note).toContain('튜토리얼');
    a.send({ t: 'tutorialDone' });
    a.send({ t: 'rename', name: '두번째' });
    const next = await a.wait('profile', (m) => m.profile.name === '두번째');
    expect(next.profile.coins).toBe(w.profile.coins + TUTORIAL_COINS);
    expect(a.msgs.some((m) => m.t === 'profile' && m.note?.includes('튜토리얼'))).toBe(false);
    a.close();
  });
});
