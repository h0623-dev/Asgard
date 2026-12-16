import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer } from 'ws';
import { GameServer } from '../server/game-server.ts';
import { MemoryStore } from '../server/store.ts';
import {
  ATTEND_REWARDS, DAILY_BONUS, DAILY_COUNT, MAIL_DAYS, MAIL_EVENTS, MAIL_MAX, MISSIONS,
  addMail, attend, claimMail, claimMission, claimableMissions, dailyUpdate, dayEnd, dayOf, giveEvents, mailCount, missionText,
  pickMissions, pruneMail, rollDaily, track, trackMatch, type Mission,
} from '../src/shared/daily.ts';
import { levelCost, newProfile, repairProfile, type Profile } from '../src/shared/progression.ts';
import { Client as WsClient } from './helpers/ws-client.ts';

/** 2026-12-16 0시(대한민국 시간) */
const D16 = Date.UTC(2026, 11, 15, 15);
const DAY = 86400_000;
const HOUR = 3600_000;

const fresh = (now = D16): Profile => newProfile('p1', '나', now);
const m = (id: Mission['id'], progress: number, claimed = false): Mission => ({ id, target: MISSIONS[id].target, reward: MISSIONS[id].reward, progress, claimed });

describe('days', () => {
  it('a day turns at midnight in Korean time', () => {
    expect(dayOf(D16)).toBe('2026-12-16');
    expect(dayOf(D16 - 1)).toBe('2026-12-15');
    expect(dayOf(D16 + DAY - 1)).toBe('2026-12-16');
    expect(dayEnd('2026-12-15')).toBe(D16);
    expect(dayEnd('2026-12-31')).toBe(Date.UTC(2026, 11, 31, 15));
  });
});

describe('daily missions', () => {
  it('picks the same missions for the same person and day, always starting with play', () => {
    const a = pickMissions('p1', '2026-12-16');
    expect(pickMissions('p1', '2026-12-16')).toEqual(a);
    expect(a).toHaveLength(DAILY_COUNT);
    expect(a[0].id).toBe('play');
    expect(new Set(a.map((x) => x.id)).size).toBe(DAILY_COUNT);
    expect(a.every((x) => x.progress === 0 && !x.claimed && x.target === MISSIONS[x.id].target)).toBe(true);
    const sets = new Set(Array.from({ length: 14 }, (_, i) => pickMissions('p1', dayOf(D16 + i * DAY)).map((x) => x.id).join()));
    expect(sets.size).toBeGreaterThan(2);
    expect(missionText(m('play', 0))).toBe('아무 판이나 3판 하기');
  });

  it('rolls to new missions only when the day changes', () => {
    const p = rollDaily(fresh(), D16);
    expect(p.daily.day).toBe('2026-12-16');
    expect(rollDaily(p, D16 + 5 * HOUR)).toBe(p);
    const next = rollDaily({ ...p, daily: { ...p.daily, bonus: true } }, D16 + DAY);
    expect(next.daily).toMatchObject({ day: '2026-12-17', bonus: false });
  });

  it('tracks progress up to the target and ignores missions it does not have', () => {
    const base: Profile = { ...fresh(), daily: { day: '2026-12-16', missions: [m('play', 0), m('battle', 3), m('chat', 0)], bonus: false } };
    expect(track(base, 'rank', 1, D16)).toBe(base);
    expect(track(base, 'play', 0, D16)).toBe(base);
    const p = track(base, 'battle', 9, D16);
    expect(p.daily.missions[1].progress).toBe(5);
    expect(track(p, 'battle', 1, D16)).toBe(p);
    // 다음 날 진행이면 새 미션으로 넘어간 뒤에 센다
    const next = track(base, 'play', 1, D16 + DAY);
    expect(next.daily.day).toBe('2026-12-17');
    expect(next.daily.missions[0]).toMatchObject({ id: 'play', progress: 1 });
  });

  it('counts a finished match by kind, battles, knock-outs and first place', () => {
    const base: Profile = { ...fresh(), daily: { day: '2026-12-16', missions: [m('play', 0), m('rank', 0), m('first', 0), m('ko', 0), m('friendly', 0), m('battle', 0)], bonus: false } };
    const p = trackMatch(base, { kind: 'rank', wins: 2, kos: 1, first: true }, D16);
    expect(p.daily.missions.map((x) => x.progress)).toEqual([1, 1, 1, 1, 0, 2]);
    const q = trackMatch(p, { kind: 'room', wins: 0, kos: 0, first: false }, D16);
    expect(q.daily.missions.map((x) => x.progress)).toEqual([2, 1, 1, 1, 1, 2]);
    const r = trackMatch(q, { kind: 'practice', wins: 1, kos: 0, first: false }, D16);
    expect(r.daily.missions.map((x) => x.progress)).toEqual([3, 1, 1, 1, 1, 3]);
  });

  it('pays a finished mission once, and the bonus after all of them', () => {
    let p: Profile = { ...fresh(), coins: 0, daily: { day: '2026-12-16', missions: [m('play', 3), m('chat', 1), m('level', 0)], bonus: false } };
    expect(claimableMissions(p, D16)).toBe(2);
    const r = claimMission(p, 0, D16);
    if (!r.ok) throw new Error(r.error);
    expect(r.profile.coins).toBe(MISSIONS.play.reward);
    expect(r.note).toContain(`${MISSIONS.play.reward}코인`);
    p = r.profile;
    expect(claimMission(p, 0, D16)).toEqual({ ok: false, error: '이미 받은 보상이에요' });
    expect(claimMission(p, 2, D16)).toEqual({ ok: false, error: '아직 다 하지 않은 미션이에요' });
    expect(claimMission(p, 7, D16)).toEqual({ ok: false, error: '없는 미션입니다' });
    expect(claimMission(p, 'bonus', D16).ok).toBe(false);
    p = (claimMission(p, 1, D16) as { profile: Profile }).profile;
    p = (claimMission(track(p, 'level', 1, D16), 2, D16) as { profile: Profile }).profile;
    expect(claimableMissions(p, D16)).toBe(1);
    const b = claimMission(p, 'bonus', D16);
    if (!b.ok) throw new Error(b.error);
    expect(b.profile.coins).toBe(MISSIONS.play.reward + MISSIONS.chat.reward + MISSIONS.level.reward + DAILY_BONUS);
    expect(claimMission(b.profile, 'bonus', D16)).toEqual({ ok: false, error: '이미 받은 보너스예요' });
    expect(claimableMissions(b.profile, D16)).toBe(0);
    // 지난날 미션은 받을 수 없다
    expect(claimMission({ ...p, daily: { ...p.daily, missions: [m('play', 3)] } }, 0, D16 + DAY).ok).toBe(false);
    expect(claimableMissions(p, D16 + DAY)).toBe(0);
  });
});

describe('attendance', () => {
  it('stamps once a day, cycles through seven gifts and sends them to the mailbox', () => {
    let p = fresh();
    const coins: number[] = [];
    for (let i = 0; i < 9; i++) {
      const a = attend(p, D16 + i * 2 * DAY); // 이틀에 한 번 와도 이어서 센다
      expect(a.attended).toBeDefined();
      coins.push(a.attended!.coins);
      p = a.profile;
      expect(attend(p, D16 + i * 2 * DAY + HOUR).profile).toBe(p);
    }
    expect(coins).toEqual([...ATTEND_REWARDS, ATTEND_REWARDS[0], ATTEND_REWARDS[1]]);
    expect(p.attend).toMatchObject({ count: 2, total: 9 });
    expect(p.mail[0]).toMatchObject({ title: '출석 2일째 선물', coins: ATTEND_REWARDS[1] });
    expect(p.coins).toBe(fresh().coins); // 코인은 우편을 받을 때 들어온다
  });
});

describe('mailbox', () => {
  it('keeps mail for thirty days, newest first, and at most MAIL_MAX', () => {
    let p = fresh();
    for (let i = 0; i < MAIL_MAX + 5; i++) p = addMail(p, { title: `편지 ${i}`, body: '', coins: 10 }, D16 + i);
    expect(p.mail).toHaveLength(MAIL_MAX);
    expect(p.mail[0].title).toBe(`편지 ${MAIL_MAX + 4}`);
    expect(p.mailSeq).toBe(MAIL_MAX + 5);
    expect(mailCount(p, D16 + MAIL_DAYS * DAY - 1)).toBe(MAIL_MAX);
    expect(pruneMail(p, D16)).toBe(p);
    expect(pruneMail(p, D16 + MAIL_DAYS * DAY + MAIL_MAX + 10).mail).toHaveLength(0);
  });

  it('claims one or all live mail into coins', () => {
    let p: Profile = { ...fresh(), coins: 0 };
    p = addMail(p, { title: 'a', body: '', coins: 50 }, D16);
    p = addMail(p, { title: 'b', body: '', coins: 70 }, D16 + DAY);
    p = addMail(p, { title: 'c', body: '', coins: 30 }, D16 + 2 * DAY);
    const one = claimMail(p, p.mail[1].id, D16 + 2 * DAY);
    if (!one.ok) throw new Error(one.error);
    expect(one.profile.coins).toBe(70);
    expect(one.profile.mail.map((x) => x.title)).toEqual(['c', 'a']);
    expect(claimMail(one.profile, p.mail[1].id, D16 + 2 * DAY).ok).toBe(false);
    // 30일이 지난 'a' 는 받을 수 없고 사라진다
    const all = claimMail(one.profile, undefined, D16 + MAIL_DAYS * DAY + HOUR);
    if (!all.ok) throw new Error(all.error);
    expect(all.profile.coins).toBe(100);
    expect(all.profile.mail).toEqual([]);
    expect(claimMail(all.profile, undefined, D16)).toEqual({ ok: false, error: '받을 우편이 없어요' });
  });

  it('gives each event gift once while it runs', () => {
    const e = MAIL_EVENTS[0];
    const p = giveEvents(fresh(), e.from);
    expect(p.mail[0]).toMatchObject({ title: e.title, coins: e.coins });
    expect(p.events).toContain(e.id);
    expect(giveEvents(p, e.from + DAY)).toBe(p);
    expect(giveEvents(fresh(), e.to).mail).toHaveLength(0);
    expect(giveEvents(fresh(), e.from - 1).mail).toHaveLength(0);
  });

  it('a daily update does everything once and nothing the second time that day', () => {
    const d = dailyUpdate(fresh(), D16);
    expect(d.attended).toEqual({ count: 1, coins: ATTEND_REWARDS[0], total: 1 });
    expect(d.profile.daily.day).toBe('2026-12-16');
    expect(d.profile.mail.some((x) => x.title === '출석 1일째 선물')).toBe(true);
    const again = dailyUpdate(d.profile, D16 + HOUR);
    expect(again.profile).toBe(d.profile);
    expect(again.attended).toBeUndefined();
  });
});

describe('saved profiles', () => {
  it('old profiles get empty daily fields and broken values are fixed', () => {
    const old = fresh() as Partial<Profile>;
    delete old.daily; delete old.attend; delete old.mail; delete old.mailSeq; delete old.events;
    const p = repairProfile(old as Profile);
    expect(p).toMatchObject({ daily: { day: '', missions: [], bonus: false }, attend: { day: '', count: 0, total: 0 }, mail: [], mailSeq: 0, events: [] });
    const bad = repairProfile({
      ...fresh(),
      daily: { day: '2026-12-16', missions: [{ id: 'nope' }, { id: 'play', target: 3, reward: 60, progress: 99, claimed: 'yes' }] as never, bonus: 1 as never },
      attend: { day: 5 as never, count: 40, total: -3 },
      mail: [{ id: 9, at: 1, title: 'x'.repeat(200), body: 'b', coins: -5, until: 2 }, null as never],
      mailSeq: 2, events: ['a', 3 as never],
    });
    expect(bad.daily).toEqual({ day: '2026-12-16', missions: [{ id: 'play', target: 3, reward: 60, progress: 3, claimed: false }], bonus: false });
    expect(bad.attend).toEqual({ day: '', count: ATTEND_REWARDS.length, total: 0 });
    expect(bad.mail).toEqual([{ id: 9, at: 1, title: 'x'.repeat(60), body: 'b', coins: 0, until: 2 }]);
    expect(bad.mailSeq).toBe(9);
    expect(bad.events).toEqual(['a']);
    expect(repairProfile(JSON.parse(JSON.stringify(dailyUpdate(fresh(), D16).profile)))).toEqual(dailyUpdate(fresh(), D16).profile);
  });
});

let http: Server;
let game: GameServer;
let store: MemoryStore;
let url = '';
class Client extends WsClient { constructor() { super(url); } }

beforeAll(async () => {
  store = new MemoryStore();
  game = new GameServer({ store, animScale: 0, botThinkMs: 0, turnSeconds: 0.05, battleSeconds: 0.05, queueSeconds: 0.2, plazaMs: 50 });
  http = createServer();
  game.attach(new WebSocketServer({ server: http, path: '/ws' }));
  await new Promise<void>((r) => http.listen(0, r));
  url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws`;
});
afterAll(() => { game.close(); http.close(); });

describe('daily server', () => {
  it('the first visit of the day stamps attendance and mails the gift; claiming mail pays coins', async () => {
    const a = new Client();
    const w = await a.hello();
    const at = await a.wait('attend');
    expect(at).toMatchObject({ count: 1, coins: ATTEND_REWARDS[0], total: 1 });
    expect(w.profile.daily.day).toBe(dayOf(Date.now()));
    expect(w.profile.daily.missions).toHaveLength(DAILY_COUNT);
    expect(w.profile.attend.count).toBe(1);
    const gift = w.profile.mail.find((x) => x.title === '출석 1일째 선물')!;
    expect(gift.coins).toBe(ATTEND_REWARDS[0]);
    const total = w.profile.mail.reduce((s, x) => s + x.coins, 0);
    a.send({ t: 'mailClaim', id: gift.id });
    const one = await a.wait('profile');
    expect(one.profile.coins).toBe(w.profile.coins + gift.coins);
    expect(one.note).toBe(`${gift.coins}코인을 받았어요`);
    a.send({ t: 'mailClaim' });
    const all = await a.wait('profile');
    expect(all.profile.coins).toBe(w.profile.coins + total);
    expect(all.profile.mail).toEqual([]);
    a.send({ t: 'mailClaim' });
    expect((await a.wait('error')).message).toBe('받을 우편이 없어요');
    a.send({ t: 'missionClaim', idx: 0 });
    expect((await a.wait('error')).message).toBe('아직 다 하지 않은 미션이에요');
    expect(store.byId(w.profile.id)?.coins).toBe(all.profile.coins);
    a.close();
    // 같은 날 다시 들어오면 출석은 그대로
    const b = new Client();
    const w2 = await b.hello(w.token);
    expect(w2.profile.attend).toEqual(all.profile.attend);
    b.send({ t: 'daily' });
    await new Promise((r) => setTimeout(r, 150));
    expect(b.msgs.some((x) => x.t === 'attend' || x.t === 'profile')).toBe(false);
    b.close();
  });

  it('plaza chat and level-ups move their missions, and rewards and the bonus are paid', async () => {
    const [token, p] = store.create(Date.now());
    const day = dayOf(Date.now());
    store.save({ ...p, coins: 500, daily: { day, missions: [m('play', 3), m('chat', 0), m('level', 0)], bonus: false } });
    const a = new Client();
    const w = await a.hello(token);
    await a.wait('attend');
    a.send({ t: 'missionClaim', idx: 0 });
    const r0 = await a.wait('profile', (x) => !!x.note);
    expect(r0.profile.coins).toBe(w.profile.coins + MISSIONS.play.reward);
    a.send({ t: 'chat', ch: 'plaza', text: '안녕하세요' });
    const c = await a.wait('profile', (x) => x.profile.daily.missions[1].progress === 1);
    expect(c.note).toBeUndefined();
    a.send({ t: 'missionClaim', idx: 1 });
    await a.wait('profile', (x) => x.profile.daily.missions[1].claimed);
    a.send({ t: 'levelUp', id: 'dao' });
    const lv = await a.wait('profile', (x) => x.profile.daily.missions[2].progress === 1);
    expect(lv.profile.chars.dao).toBe(2);
    a.send({ t: 'missionClaim', idx: 2 });
    await a.wait('profile', (x) => x.profile.daily.missions[2].claimed);
    a.send({ t: 'missionClaim', idx: 'bonus' });
    const bonus = await a.wait('profile', (x) => x.profile.daily.bonus);
    expect(bonus.profile.coins).toBe(w.profile.coins + MISSIONS.play.reward + MISSIONS.chat.reward - levelCost(1) + MISSIONS.level.reward + DAILY_BONUS);
    a.send({ t: 'missionClaim', idx: 'bonus' });
    expect((await a.wait('error')).message).toBe('이미 받은 보너스예요');
    a.close();
  });

  it('a finished match counts toward the missions', async () => {
    const [token, p] = store.create(Date.now());
    store.save({ ...p, daily: { day: dayOf(Date.now()), missions: [m('play', 0), m('rank', 0), m('friendly', 0)], bonus: false } });
    const a = new Client();
    await a.hello(token);
    a.send({ t: 'practice' });
    const res = await a.wait('result', () => true, 20000);
    expect(res.profile.daily.missions.map((x) => x.progress)).toEqual([1, 0, 0]);
    a.send({ t: 'quick' });
    const res2 = await a.wait('result', () => true, 20000);
    expect(res2.profile.daily.missions.map((x) => x.progress)).toEqual([2, 1, 0]);
    expect(store.byId(p.id)?.daily.missions[0].progress).toBe(2);
    a.close();
  }, 45000);
});
