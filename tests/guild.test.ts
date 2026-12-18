import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer } from 'ws';
import { GameServer } from '../server/game-server.ts';
import { SqliteStore } from '../server/sqlite.ts';
import { MemoryStore, type ProfileStore } from '../server/store.ts';
import { GUILD_COST, GUILD_GAP_MS, GUILD_MAX, guildNameError } from '../src/shared/guild.ts';
import { Client as WsClient } from './helpers/ws-client.ts';

describe('guild names', () => {
  it('allow 2~8 Korean, English or digits and refuse bad words', () => {
    expect(guildNameError('물풍선단')).toBe('');
    expect(guildNameError('Boom99')).toBe('');
    expect(guildNameError('가')).not.toBe('');
    expect(guildNameError('아홉글자가넘는이름')).not.toBe('');
    expect(guildNameError('띄어 쓰기')).not.toBe('');
    expect(guildNameError('시발길드')).toMatch(/쓸 수 없는/);
  });
});

const stores: [string, () => ProfileStore][] = [
  ['memory', () => new MemoryStore()],
  ['sqlite', () => new SqliteStore(':memory:')],
];
for (const [kind, make] of stores) {
  describe(`guilds (${kind} store)`, () => {
    it('create, join, list, hand over the master, and clean up when accounts go', () => {
      const st = make();
      const [, a] = st.create(1);
      const [, b] = st.create(1);
      const [, c] = st.create(1);
      const g = st.createGuild('물풍선단', a.id, 10)!;
      expect(g).toMatchObject({ name: '물풍선단', master: a.id, notice: '' });
      expect(st.createGuild('물풍선단', b.id, 11)).toBeNull(); // 같은 이름
      expect(st.createGuild('다른길드', a.id, 11)).toBeNull(); // 이미 길드에 있다
      expect(st.createGuild('boom', b.id, 12)).not.toBeNull();
      expect(st.createGuild('BOOM', c.id, 13)).toBeNull(); // 대소문자만 다른 이름
      st.leaveGuild(b.id); // b 혼자였던 길드는 없어진다
      expect(st.guildList('boom', 10)).toEqual([]);
      expect(st.joinGuild(g.id, b.id, 20)).toBe(true);
      expect(st.joinGuild(g.id, b.id, 21)).toBe(false);
      expect(st.joinGuild('nope', c.id, 21)).toBe(false);
      expect(st.joinGuild(g.id, c.id, 30)).toBe(true);
      expect(st.guildOf(c.id)?.id).toBe(g.id);
      expect(st.guildMembers(g.id).map((m) => m.profile)).toEqual([a.id, b.id, c.id]);
      expect(st.guildList('', 10)).toMatchObject([{ id: g.id, members: 3 }]);
      expect(st.guildList('풍선', 10)).toHaveLength(1);
      expect(st.guildList('%', 10)).toHaveLength(0);
      st.updateGuild(g.id, { notice: '매일 저녁 9시' });
      st.updateGuild(g.id, { master: 'stranger' }); // 길드원이 아니면 안 바뀐다
      expect(st.guild(g.id)).toMatchObject({ notice: '매일 저녁 9시', master: a.id });
      // 길드장이 나가면 가장 먼저 들어온 길드원이 길드장
      expect(st.leaveGuild(a.id)).toMatchObject({ id: g.id, rec: { master: b.id } });
      expect(st.leaveGuild(a.id)).toBeNull();
      // 계정을 지우면 길드에서 빠지고 길드장이 넘어간다
      st.delete(b.id);
      expect(st.guild(g.id)?.master).toBe(c.id);
      // 오래 쉰 계정을 정리하면 마지막 길드원이 빠지고 길드가 없어진다
      st.touch(a.id, 50);
      st.touch(c.id, 5);
      expect(st.purge(10)).toBe(1);
      expect(st.guild(g.id)).toBeNull();
      expect(st.guildOf(c.id)).toBeNull();
      st.close();
    });
  });
}

let http: Server;
let game: GameServer;
let store: MemoryStore;
let url = '';
class Client extends WsClient { constructor() { super(url); } }
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const GAP = GUILD_GAP_MS + 50;

/** 코인이 넉넉한 새 계정으로 접속 */
async function rich(coins = 5000) {
  const [token, p] = store.create(Date.now());
  store.save({ ...p, coins });
  const c = new Client();
  const w = await c.hello(token);
  return { c, w };
}

beforeAll(async () => {
  store = new MemoryStore();
  game = new GameServer({ store, animScale: 0, botThinkMs: 0, turnSeconds: 30, queueSeconds: 30, plazaMs: 50 });
  http = createServer();
  game.attach(new WebSocketServer({ server: http, path: '/ws' }));
  await new Promise<void>((r) => http.listen(0, r));
  url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws`;
});
afterAll(() => { game.close(); http.close(); });

describe('guild server', () => {
  it('create for coins → others find and join → guild chat → notice → kick → hand over → leave', async () => {
    const { c: a, w: wa } = await rich();
    const { c: b, w: wb } = await rich(0);
    expect((await a.wait('guild')).guild).toBeNull();
    // 코인이 모자라면 못 만든다
    b.send({ t: 'guildCreate', name: '가난한길드' });
    expect((await b.wait('error')).message).toMatch(/코인/);
    a.send({ t: 'guildCreate', name: '물풍선단' });
    const made = await a.wait('profile', (m) => !!m.note);
    expect(made.profile.coins).toBe(5000 - GUILD_COST);
    const mine = await a.wait('guild', (m) => !!m.guild);
    expect(mine.guild).toMatchObject({ name: '물풍선단', max: GUILD_MAX, members: [{ uid: wa.uid, master: true, state: 'lobby' }] });
    expect(mine.history?.[0]).toMatchObject({ ch: 'guild', sys: true });
    // b 가 목록에서 찾아 들어간다
    b.send({ t: 'guildList', q: '풍선' });
    const list = await b.wait('guildList');
    expect(list.list).toMatchObject([{ id: mine.guild!.id, name: '물풍선단', members: 1, master: wa.profile.name }]);
    b.send({ t: 'guildJoin', id: list.list[0].id });
    const joined = await b.wait('guild', (m) => !!m.guild);
    expect(joined.guild!.members.map((m) => m.uid)).toEqual([wa.uid, wb.uid]);
    expect((await a.line((l) => l.ch === 'guild' && !!l.sys && l.text.includes('들어왔어요'))).text).toContain(wb.profile.name);
    await a.wait('guild', (m) => m.guild?.members.length === 2);
    // 길드 채팅은 길드원에게
    const { c: x } = await rich();
    b.send({ t: 'chat', ch: 'guild', text: '안녕하세요' });
    expect(await a.line((l) => l.ch === 'guild' && !l.sys)).toMatchObject({ uid: wb.uid, text: '안녕하세요' });
    await pause(150);
    expect(x.msgs.some((m) => m.t === 'chat' && m.line.ch === 'guild' && !m.line.sys)).toBe(false);
    x.send({ t: 'chat', ch: 'guild', text: '나도' });
    expect((await x.wait('error')).message).toMatch(/길드에 들어가면/);
    // 길드장만 공지·내보내기
    b.send({ t: 'guildNotice', text: '내가 길드장' });
    expect((await b.wait('error')).message).toMatch(/길드장만/);
    await pause(GAP);
    a.send({ t: 'guildNotice', text: '매일 저녁 9시에 모여요' });
    await b.wait('guild', (m) => m.guild?.notice === '매일 저녁 9시에 모여요');
    await pause(GAP);
    a.send({ t: 'guildKick', uid: wb.uid });
    expect((await b.wait('notice', (m) => m.message.includes('나가게'))).message).toContain('물풍선단');
    expect((await b.wait('guild', (m) => m.guild === null)).guild).toBeNull();
    // 내보낸 사람은 하루 동안 다시 못 들어온다
    await pause(GAP);
    b.send({ t: 'guildJoin', id: mine.guild!.id });
    expect((await b.wait('error')).message).toMatch(/다시 들어갈 수/);
    // 길드장 넘기기 → 나가면 남은 길드원이 길드장
    const { c: d, w: wd } = await rich();
    d.send({ t: 'guildJoin', id: mine.guild!.id });
    await d.wait('guild', (m) => !!m.guild);
    await pause(GAP);
    a.send({ t: 'guildMaster', uid: wd.uid });
    await d.wait('guild', (m) => m.guild?.members[0]?.uid === wd.uid && m.guild?.members[0]?.master === true);
    await pause(GAP);
    a.send({ t: 'guildLeave' });
    expect((await a.wait('guild', (m) => m.guild === null)).guild).toBeNull();
    await d.wait('guild', (m) => m.guild?.members.length === 1);
    // 마지막 한 명이 나가면 길드가 없어진다
    await pause(GAP);
    d.drain();
    d.send({ t: 'guildLeave' });
    await d.wait('guild', (m) => m.guild === null);
    expect(store.guild(mine.guild!.id)).toBeNull();
    for (const c of [a, b, x, d]) c.close();
  }, 30_000);

  it('whispers go only to an online friend', async () => {
    const { c: a, w: wa } = await rich();
    const { c: b, w: wb } = await rich();
    const { c: x, w: wx } = await rich();
    store.makeFriends(wa.profile.id, wb.profile.id, Date.now());
    // 친구 목록을 다시 읽게 다시 접속
    a.close();
    const a2 = new Client();
    await a2.hello(store.addToken(wa.profile.id, Date.now()));
    await a2.wait('friends', (m) => m.list[0]?.state === 'lobby');
    a2.send({ t: 'chat', ch: 'friend', text: '같이 할래?', to: wb.uid });
    const got = await b.line((l) => l.ch === 'friend');
    expect(got).toMatchObject({ uid: wa.uid, to: wb.uid, toName: wb.profile.name, text: '같이 할래?' });
    expect(await a2.line((l) => l.ch === 'friend')).toMatchObject({ to: wb.uid });
    await pause(150);
    expect(x.msgs.some((m) => m.t === 'chat' && m.line.ch === 'friend')).toBe(false);
    // 친구가 아니면 / 접속하지 않았으면 안 된다
    await pause(1100);
    a2.send({ t: 'chat', ch: 'friend', text: '안녕', to: wx.uid });
    expect((await a2.wait('error')).message).toMatch(/친구에게만/);
    b.close();
    await pause(150);
    await pause(1100);
    a2.send({ t: 'chat', ch: 'friend', text: '어디 갔어', to: wb.uid });
    expect((await a2.wait('error')).message).toMatch(/접속해 있지 않아요/);
    a2.close();
    x.close();
  }, 15_000);

  it('deleting an account takes it out of its guild', async () => {
    const { c: a } = await rich();
    const { c: b, w: wb } = await rich();
    a.send({ t: 'guildCreate', name: '지울길드' });
    const g = (await a.wait('guild', (m) => !!m.guild)).guild!;
    b.send({ t: 'guildJoin', id: g.id });
    await b.wait('guild', (m) => !!m.guild);
    await a.wait('guild', (m) => m.guild?.members.length === 2);
    a.send({ t: 'deleteAccount' });
    await a.wait('deleted');
    const left = await b.wait('guild', (m) => m.guild?.members.length === 1);
    expect(left.guild!.members[0]).toMatchObject({ uid: wb.uid, master: true });
    a.close();
    b.close();
  });
});
