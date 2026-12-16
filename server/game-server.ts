/**
 * 온라인 대전 서버(권위 서버).
 *
 * - 손님 계정(토큰) → 프로필(코인, 캐릭터, 팀)
 * - 빠른 대전: 4명이 모이면 시작, QUEUE_SECONDS가 지나면 빈자리를 봇으로 채워 시작
 * - 방 만들기: 4글자 코드로 친구 초대, 방장이 시작(빈자리는 봇)
 * - 연습: 봇 3명과 바로 시작(보상 절반)
 * - 판 진행: 모든 주사위·규칙은 서버가 처리, 행동 제한 시간이 지나면 봇이 대신 둔다
 *   (전투 준비 때는 덤빈 팀과 막는 팀이 함께 고른다 → 차례가 아닌 자리도 행동할 수 있다)
 * - 연결이 끊기면 그동안 봇이 대신 두고, 다시 접속하면 같은 자리로 돌아온다
 */
import { randomBytes, randomInt } from 'node:crypto';
import type { WebSocket, WebSocketServer } from 'ws';
import { botAction, fallbackAction } from '../src/shared/ai.ts';
import { CHAR_IDS, type CharId } from '../src/shared/data.ts';
import { averageLevel, botName, botTeam, shuffle } from '../src/shared/match.ts';
import {
  applyMatch, levelUp, setTeam, summon, teamOf, validName, type Profile, type ProfileResult,
} from '../src/shared/progression.ts';
import {
  BATTLE_SECONDS, EMOTES, PROTOCOL_VERSION, QUEUE_SECONDS, TURN_SECONDS, animMs,
  type ClientMsg, type SeatInfo, type ServerMsg,
} from '../src/shared/protocol.ts';
import {
  act, createGame, eventFor, viewFor, waitingSeats, type Action, type GameEvent, type GameState, type Pick, type TeamMember,
} from '../src/shared/rules.ts';
import type { ProfileStore } from './store.ts';

export interface ServerOptions {
  store: ProfileStore;
  turnSeconds?: number;
  battleSeconds?: number;
  queueSeconds?: number;
  /** 애니메이션 대기 배율(테스트는 0) */
  animScale?: number;
  /** 봇이 생각하는 척하는 시간(ms) */
  botThinkMs?: number;
  log?: (msg: string) => void;
}

class Session {
  profile: Profile | null = null;
  match: Match | null = null;
  seat = -1;
  room: Room | null = null;
  queued = false;
  alive = true;
  lastEmote = 0;
  budget = 20;
  /** 앱의 빌드 번호(hello) */
  build = '';
  readonly ws: WebSocket;
  constructor(ws: WebSocket) { this.ws = ws; }
}

interface SeatRt { session: Session | null; profileId: string | null; name: string; bot: boolean; connected: boolean; team: TeamMember[] }

interface Match {
  id: string;
  state: GameState;
  seats: SeatRt[];
  practice: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  deadlineAt: number;
  /** 같은 전투 준비 동안은 제한 시간을 다시 세지 않는다 */
  deadlineKey: string | null;
  ended: boolean;
}

interface Room { code: string; host: Session; members: Session[] }

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** 클라이언트가 보낸 행동을 검사해 정해진 모양으로만 받는다 */
function parseAction(a: unknown): Action | null {
  if (!a || typeof a !== 'object') return null;
  const x = a as Record<string, unknown>;
  const int = (v: unknown) => (Number.isInteger(v) ? (v as number) : null);
  switch (x.t) {
    case 'roll': return { t: 'roll' };
    case 'item': return int(x.slot) === null ? null : { t: 'item', slot: x.slot as number };
    case 'skill': return int(x.idx) === null ? null : { t: 'skill', idx: x.idx as number };
    case 'branch': return int(x.choice) === null ? null : { t: 'branch', choice: x.choice as number };
    case 'challenge': return typeof x.fight === 'boolean' ? { t: 'challenge', fight: x.fight } : null;
    case 'battle': {
      const p = x.pick as Record<string, unknown> | undefined;
      if (!p || typeof p !== 'object') return null;
      let pick: Pick | null = null;
      if (p.k === 'none') pick = { k: 'none' };
      else if (p.k === 'card' && int(p.slot) !== null) pick = { k: 'card', slot: p.slot as number };
      else if (p.k === 'skill' && int(p.idx) !== null) pick = { k: 'skill', idx: p.idx as number };
      return pick ? { t: 'battle', pick } : null;
    }
    default: return null;
  }
}
const isCharId = (x: unknown): x is CharId => typeof x === 'string' && (CHAR_IDS as readonly string[]).includes(x);

export class GameServer {
  private sessions = new Set<Session>();
  private queue: Session[] = [];
  private queueTimer: ReturnType<typeof setTimeout> | null = null;
  private queueStarted = 0;
  private rooms = new Map<string, Room>();
  private matches = new Map<string, Match>();
  /** 프로필 id → 진행 중인 판(재접속용) */
  private active = new Map<string, Match>();
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private readonly store: ProfileStore;
  private readonly turnMs: number;
  private readonly battleMs: number;
  private readonly queueMs: number;
  private readonly animScale: number;
  private readonly botThinkMs: number;
  private readonly log: (msg: string) => void;
  /** 지금 내보낸 업데이트 묶음의 빌드 번호(latest.json). 이것과 다른 앱은 업데이트를 요구한다. null 이면 확인 안 함 */
  private release: string | null = null;

  constructor(opts: ServerOptions) {
    this.store = opts.store;
    this.turnMs = (opts.turnSeconds ?? TURN_SECONDS) * 1000;
    this.battleMs = (opts.battleSeconds ?? BATTLE_SECONDS) * 1000;
    this.queueMs = (opts.queueSeconds ?? QUEUE_SECONDS) * 1000;
    this.animScale = opts.animScale ?? 1;
    this.botThinkMs = opts.botThinkMs ?? 700;
    this.log = opts.log ?? (() => {});
  }

  attach(wss: WebSocketServer): void {
    wss.on('connection', (ws) => this.connect(ws));
    this.heartbeat = setInterval(() => {
      for (const s of this.sessions) {
        if (!s.alive) { s.ws.terminate(); continue; }
        s.alive = false;
        s.budget = 20;
        try { s.ws.ping(); } catch { /* 닫히는 중 */ }
      }
    }, 20000);
  }

  close(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.queueTimer) clearTimeout(this.queueTimer);
    for (const m of this.matches.values()) if (m.timer) clearTimeout(m.timer);
    for (const s of this.sessions) s.ws.close();
  }

  stats() { return { sessions: this.sessions.size, queue: this.queue.length, rooms: this.rooms.size, matches: this.matches.size, release: this.release }; }

  /**
   * 자동 업데이트(절대 규칙, CLAUDE.md): 새 묶음을 내보냈다(server/release.ts 가 latest.json 을 보고 부른다).
   * 다른 빌드로 접속해 있는 앱에는 모두 {t:'update'} 를 보내고 끊는다 → 앱은 "업데이트가 필요합니다" 후 종료,
   * 다음에 켤 때 새 묶음을 받는다. 판 도중이던 사람은 연결이 끊긴 것과 같이 처리된다(봇이 대신 둔다)
   */
  setRelease(build: string | null): void {
    if (build === this.release) return;
    this.release = build;
    if (!build) return;
    let n = 0;
    for (const s of [...this.sessions]) {
      if (!s.profile || s.build === build) continue; // hello 전이면 hello 에서 확인한다
      this.requireUpdate(s);
      n++;
    }
    this.log(`release ${build}: asked ${n} app(s) to update`);
  }

  private requireUpdate(s: Session): void {
    this.send(s, { t: 'update' });
    this.disconnect(s);
    s.ws.close();
  }

  // ── 연결 ──
  private connect(ws: WebSocket): void {
    const s = new Session(ws);
    this.sessions.add(s);
    ws.on('pong', () => { s.alive = true; });
    ws.on('message', (data) => {
      if (--s.budget < 0) return; // 너무 많은 메시지는 버린다
      let msg: ClientMsg;
      try { msg = JSON.parse(String(data)); } catch { this.send(s, { t: 'error', message: '잘못된 메시지' }); return; }
      try { this.onMessage(s, msg); } catch (err) {
        this.log(`message error: ${(err as Error).stack ?? err}`);
        this.send(s, { t: 'error', message: '서버 오류' });
      }
    });
    ws.on('close', () => this.disconnect(s));
    ws.on('error', () => {});
    // 1초마다 메시지 예산 회복
    const refill = setInterval(() => { s.budget = Math.min(20, s.budget + 10); }, 1000);
    ws.on('close', () => clearInterval(refill));
  }

  private send(s: Session | null, msg: ServerMsg): void {
    if (!s || s.ws.readyState !== 1) return;
    s.ws.send(JSON.stringify(msg));
  }

  private onMessage(s: Session, msg: ClientMsg): void {
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
    if (msg.t === 'hello') { this.hello(s, msg); return; }
    if (!s.profile) { this.send(s, { t: 'error', message: '먼저 접속(hello)이 필요합니다' }); return; }
    switch (msg.t) {
      case 'rename': {
        const name = typeof msg.name === 'string' ? msg.name.trim() : '';
        if (!validName(name)) { this.send(s, { t: 'error', message: '이름은 2~10자, 한글·영문·숫자·_만 쓸 수 있습니다' }); return; }
        this.applyProfile(s, { ok: true, profile: { ...s.profile, name } });
        return;
      }
      case 'setTeam':
        if (!Array.isArray(msg.team) || !msg.team.every(isCharId)) return;
        this.applyProfile(s, setTeam(s.profile, msg.team));
        return;
      case 'levelUp':
        if (!isCharId(msg.id)) return;
        this.applyProfile(s, levelUp(s.profile, msg.id));
        return;
      case 'summon':
        this.applyProfile(s, summon(s.profile, randomInt(0, 1_000_000) / 1_000_000));
        return;
      case 'quick': this.joinQueue(s); return;
      case 'cancel': this.leaveQueue(s); return;
      case 'practice':
        if (this.busy(s)) return;
        this.startMatch([s], true);
        return;
      case 'createRoom': this.createRoom(s); return;
      case 'joinRoom': this.joinRoom(s, typeof msg.code === 'string' ? msg.code.toUpperCase().trim() : ''); return;
      case 'startRoom': this.startRoom(s); return;
      case 'leave': this.leave(s); return;
      case 'act': this.humanAct(s, msg.a); return;
      case 'emote': this.emote(s, msg.id); return;
      case 'deleteAccount': this.deleteAccount(s); return;
      default: return;
    }
  }

  private hello(s: Session, msg: { v: number; token?: string; build?: unknown }): void {
    if (s.profile) return;
    s.build = typeof msg.build === 'string' ? msg.build.slice(0, 80) : '';
    if (msg.v !== PROTOCOL_VERSION) {
      // 자동 업데이트가 있는 앱(3 이상)이 서버보다 낡았으면 업데이트를 요구한다. 서버가 더 낡았으면(바꾸는 중) 잠시 뒤에
      if (typeof msg.v === 'number' && msg.v >= 3 && msg.v < PROTOCOL_VERSION) this.requireUpdate(s);
      else this.send(s, { t: 'error', message: msg.v > PROTOCOL_VERSION ? '서버 점검 중입니다. 잠시 뒤에 다시 접속해 주세요' : '앱을 최신 버전으로 업데이트해 주세요' });
      return;
    }
    if (this.release && s.build !== this.release) { this.requireUpdate(s); return; }
    let token = typeof msg.token === 'string' && msg.token.length < 100 ? msg.token : '';
    let profile = token ? this.store.byToken(token) : null;
    if (profile) this.store.touch(profile.id, Date.now());
    else [token, profile] = this.store.create(Date.now());
    // 같은 계정의 예전 연결은 끊는다
    for (const o of this.sessions) {
      if (o !== s && o.profile?.id === profile.id) {
        this.send(o, { t: 'error', message: '다른 기기에서 접속했습니다' });
        this.disconnect(o);
        o.ws.close();
      }
    }
    s.profile = profile;
    this.send(s, { t: 'welcome', token, profile });
    const m = this.active.get(profile.id);
    if (m && !m.ended) this.resume(s, m);
  }

  /** 이용자가 앱에서 계정을 지운다. 판 도중이면 끝난 뒤에 */
  private deleteAccount(s: Session): void {
    const id = s.profile!.id;
    const m = this.active.get(id);
    if ((m && !m.ended) || (s.match && !s.match.ended)) { this.send(s, { t: 'error', message: '판이 끝난 뒤에 지울 수 있습니다' }); return; }
    this.leaveQueue(s);
    this.leaveRoom(s);
    this.store.delete(id);
    s.profile = null;
    this.log('account deleted');
    this.send(s, { t: 'deleted' });
  }

  private applyProfile(s: Session, r: ProfileResult): void {
    if (!r.ok) { this.send(s, { t: 'error', message: r.error }); return; }
    s.profile = r.profile;
    this.store.save(r.profile);
    this.send(s, { t: 'profile', profile: r.profile, note: r.note, summoned: r.summoned });
  }

  private busy(s: Session): boolean {
    if (s.match || s.room || s.queued) { this.send(s, { t: 'error', message: '이미 대전 중이거나 기다리는 중입니다' }); return true; }
    return false;
  }

  private disconnect(s: Session): void {
    if (!this.sessions.has(s)) return;
    this.sessions.delete(s);
    this.leaveQueue(s);
    this.leaveRoom(s);
    const m = s.match;
    if (m && !m.ended) {
      const rt = m.seats[s.seat];
      if (rt.session === s) {
        rt.session = null;
        rt.connected = false;
        this.broadcast(m, { t: 'seats', seats: this.seatInfo(m) });
        if (waitingSeats(m.state).includes(s.seat)) this.schedule(m, 0);
      }
    }
    s.match = null;
  }

  // ── 빠른 대전 ──
  private joinQueue(s: Session): void {
    if (this.busy(s)) return;
    s.queued = true;
    this.queue.push(s);
    if (this.queue.length >= 4) { this.flushQueue(); return; }
    if (!this.queueTimer) {
      this.queueStarted = Date.now();
      this.queueTimer = setTimeout(() => this.flushQueue(), this.queueMs);
    }
    this.queueStatus();
  }

  private leaveQueue(s: Session): void {
    if (!s.queued) return;
    s.queued = false;
    this.queue = this.queue.filter((q) => q !== s);
    if (!this.queue.length && this.queueTimer) { clearTimeout(this.queueTimer); this.queueTimer = null; }
    this.queueStatus();
  }

  private queueStatus(): void {
    const left = Math.max(0, Math.ceil((this.queueStarted + this.queueMs - Date.now()) / 1000));
    for (const q of this.queue) this.send(q, { t: 'queue', waiting: this.queue.length, seconds: left });
  }

  private flushQueue(): void {
    if (this.queueTimer) { clearTimeout(this.queueTimer); this.queueTimer = null; }
    const group = this.queue.splice(0, 4);
    for (const g of group) g.queued = false;
    if (group.length) this.startMatch(group, false);
    if (this.queue.length) {
      this.queueStarted = Date.now();
      this.queueTimer = setTimeout(() => this.flushQueue(), this.queueMs);
      this.queueStatus();
    }
  }

  // ── 방 ──
  private createRoom(s: Session): void {
    if (this.busy(s)) return;
    let code = '';
    do { code = Array.from({ length: 4 }, () => ROOM_CHARS[randomInt(0, ROOM_CHARS.length)]).join(''); } while (this.rooms.has(code));
    const room: Room = { code, host: s, members: [s] };
    this.rooms.set(code, room);
    s.room = room;
    this.roomStatus(room);
  }

  private joinRoom(s: Session, code: string): void {
    if (this.busy(s)) return;
    const room = this.rooms.get(code);
    if (!room) { this.send(s, { t: 'error', message: '방을 찾을 수 없습니다' }); return; }
    if (room.members.length >= 4) { this.send(s, { t: 'error', message: '방이 가득 찼습니다' }); return; }
    room.members.push(s);
    s.room = room;
    this.roomStatus(room);
  }

  private leaveRoom(s: Session): void {
    const room = s.room;
    if (!room) return;
    s.room = null;
    room.members = room.members.filter((m) => m !== s);
    if (!room.members.length) { this.rooms.delete(room.code); return; }
    if (room.host === s) room.host = room.members[0];
    this.roomStatus(room);
  }

  private roomStatus(room: Room): void {
    const seats: SeatInfo[] = room.members.map((m, i) => ({ seat: i, name: m.profile!.name, bot: false, connected: true, team: teamOf(m.profile!) }));
    for (const m of room.members) this.send(m, { t: 'room', code: room.code, host: room.host === m, seats });
  }

  private startRoom(s: Session): void {
    const room = s.room;
    if (!room || room.host !== s) { this.send(s, { t: 'error', message: '방장만 시작할 수 있습니다' }); return; }
    this.rooms.delete(room.code);
    const members = [...room.members];
    for (const m of members) m.room = null;
    this.startMatch(members, false);
  }

  private leave(s: Session): void {
    this.leaveQueue(s);
    this.leaveRoom(s);
    const m = s.match;
    if (m && !m.ended) {
      // 판을 나가면 그 자리는 끝까지 봇이 둔다(보상 없음)
      const rt = m.seats[s.seat];
      rt.session = null;
      rt.connected = false;
      rt.bot = true;
      if (rt.profileId) this.active.delete(rt.profileId);
      rt.profileId = null;
      this.broadcast(m, { t: 'seats', seats: this.seatInfo(m) });
      if (waitingSeats(m.state).includes(s.seat)) this.schedule(m, 0);
    }
    s.match = null;
    s.seat = -1;
    this.send(s, { t: 'left' });
  }

  // ── 판 ──
  private startMatch(humans: Session[], practice: boolean): void {
    const rand = (n: number) => randomInt(0, n);
    const level = averageLevel(humans.map((h) => teamOf(h.profile!)));
    // 자리 순서는 무작위(먼저 굴리는 이점이 한 사람에게 몰리지 않게)
    const order = shuffle<Session | null>([...humans, ...Array(4 - humans.length).fill(null)], rand);
    const usedNames = new Set<string>();
    const leads = new Set(humans.map((h) => teamOf(h.profile!)[0].id));
    const seats: SeatRt[] = order.map((h) => {
      if (h) return { session: h, profileId: h.profile!.id, name: h.profile!.name, bot: false, connected: true, team: teamOf(h.profile!) };
      const team = botTeam(level, rand, leads);
      return { session: null, profileId: null, name: botName(team, usedNames), bot: true, connected: true, team };
    });
    const state = createGame(seats.map((r) => ({ name: r.name, bot: r.bot, team: r.team })), randomInt(0, 2 ** 31));
    const m: Match = { id: randomBytes(6).toString('base64url'), state, seats, practice, timer: null, deadlineAt: 0, deadlineKey: null, ended: false };
    this.matches.set(m.id, m);
    seats.forEach((r, seat) => {
      if (!r.session) return;
      r.session.match = m;
      r.session.seat = seat;
      this.active.set(r.profileId!, m);
    });
    this.log(`match ${m.id} start: ${seats.map((r) => r.name).join(', ')}${practice ? ' (practice)' : ''}`);
    this.schedule(m, 0);
    for (const r of seats) if (r.session) this.sendStart(r.session, m);
  }

  private sendStart(s: Session, m: Match): void {
    this.send(s, {
      t: 'start', matchId: m.id, seat: s.seat, seats: this.seatInfo(m), state: viewFor(m.state, s.seat),
      timeLeft: this.timeLeft(m), practice: m.practice,
    });
  }

  private resume(s: Session, m: Match): void {
    const seat = m.seats.findIndex((r) => r.profileId === s.profile!.id);
    if (seat < 0) return;
    const rt = m.seats[seat];
    rt.session = s;
    rt.connected = true;
    s.match = m;
    s.seat = seat;
    this.sendStart(s, m);
    this.broadcast(m, { t: 'seats', seats: this.seatInfo(m) });
    if (waitingSeats(m.state).includes(seat)) this.schedule(m, 0);
  }

  private seatInfo(m: Match): SeatInfo[] {
    return m.seats.map((r, seat) => ({ seat, name: r.name, bot: r.bot, connected: r.bot || r.connected, team: r.team }));
  }

  private timeLeft(m: Match): number {
    return m.deadlineAt ? Math.max(0, m.deadlineAt - Date.now()) : 0;
  }

  private humansOnline(m: Match): boolean {
    return m.seats.some((r) => !r.bot && r.connected);
  }

  /**
   * 다음 행동 예약. 기다리는 자리 중 봇·끊긴 자리는 잠시 뒤 봇이 두고,
   * 사람은 제한 시간이 지나면 봇이 대신 둔다. 전투 준비는 두 자리가 함께 기다린다.
   */
  private schedule(m: Match, animDelayMs: number): void {
    if (m.timer) clearTimeout(m.timer);
    m.timer = null;
    if (m.ended) return;
    const online = this.humansOnline(m);
    const wait = online ? animDelayMs * this.animScale : 0;
    const waiting = waitingSeats(m.state);
    const auto = (seat: number) => m.seats[seat].bot || !m.seats[seat].connected;
    const humans = waiting.filter((seat) => !auto(seat));
    const bots = waiting.filter(auto);
    const st = m.state;
    const key = st.phase === 'battle' && st.battle ? `battle:${st.battle.id}` : null;
    if (!humans.length) { m.deadlineAt = 0; m.deadlineKey = null; }
    else if (!key || key !== m.deadlineKey || !m.deadlineAt) {
      m.deadlineAt = Date.now() + wait + (key ? this.battleMs : this.turnMs);
      m.deadlineKey = key;
    }
    const botAt = bots.length ? Date.now() + (online ? wait + this.botThinkMs * this.animScale : 0) : Infinity;
    const at = Math.min(botAt, humans.length ? m.deadlineAt : Infinity);
    if (at === Infinity) return;
    m.timer = setTimeout(() => this.tick(m), Math.max(0, at - Date.now()));
  }

  /** 예약된 때가 됨: 봇이 먼저, 사람은 제한 시간이 지났을 때만 대신 둔다 */
  private tick(m: Match): void {
    if (m.ended) return;
    const waiting = waitingSeats(m.state);
    const auto = (seat: number) => m.seats[seat].bot || !m.seats[seat].connected;
    const seat = waiting.find(auto) ?? (Date.now() >= m.deadlineAt - 20 ? waiting[0] : undefined);
    if (seat === undefined) { this.schedule(m, 0); return; }
    this.apply(m, seat, botAction(m.state, seat), true);
  }

  private humanAct(s: Session, a: Action): void {
    const m = s.match;
    if (!m || m.ended) { this.send(s, { t: 'error', message: '진행 중인 판이 없습니다' }); return; }
    const action = parseAction(a);
    if (!action) return;
    const err = this.apply(m, s.seat, action);
    if (err) this.send(s, { t: 'error', message: err });
  }

  /** auto: 봇이나 시간 초과로 대신 두는 행동 */
  private apply(m: Match, seat: number, a: Action, auto = false): string | null {
    const r = act(m.state, seat, a);
    if (!r.ok) {
      // 봇 행동이 실패하면(있으면 안 됨) 가장 단순한 행동으로 대신해 판이 멈추지 않게 한다
      if (auto) {
        this.log(`bot action failed in ${m.id}: ${r.error}`);
        const fb = fallbackAction(m.state);
        if (JSON.stringify(fb) !== JSON.stringify(a)) return this.apply(m, seat, fb, true);
      }
      return r.error;
    }
    if (m.state.phase === 'ended') {
      m.deadlineAt = 0;
      this.sendEvents(m, r.events);
      this.finish(m);
    } else {
      this.schedule(m, animMs(r.events));
      this.sendEvents(m, r.events);
    }
    return null;
  }

  private sendEvents(m: Match, events: GameEvent[]): void {
    const timeLeft = this.timeLeft(m);
    m.seats.forEach((r, seat) => {
      if (!r.session) return;
      this.send(r.session, { t: 'events', events: events.map((e) => eventFor(e, seat)), state: viewFor(m.state, seat), timeLeft });
    });
  }

  private broadcast(m: Match, msg: ServerMsg): void {
    for (const r of m.seats) if (r.session) this.send(r.session, msg);
  }

  private finish(m: Match): void {
    m.ended = true;
    if (m.timer) clearTimeout(m.timer);
    const ranking = m.state.ranking!;
    m.seats.forEach((r, seat) => {
      if (!r.profileId) return;
      this.active.delete(r.profileId);
      const base = r.session?.profile ?? this.store.byId(r.profileId);
      if (!base) return;
      const place = ranking.indexOf(seat) + 1;
      const st = m.state.players[seat].stats;
      let { profile, coins } = applyMatch(base, { place, wins: st.wins, kos: st.kos });
      if (m.practice) {
        const half = Math.floor(coins / 2);
        profile = { ...profile, coins: profile.coins - (coins - half) };
        coins = half;
      }
      this.store.save(profile);
      if (r.session) {
        r.session.profile = profile;
        r.session.match = null;
        r.session.seat = -1;
        this.send(r.session, { t: 'result', ranking, coins, place, profile });
      }
    });
    this.matches.delete(m.id);
    this.log(`match ${m.id} end: ${ranking.map((s) => m.seats[s].name).join(' > ')}`);
  }

  private emote(s: Session, id: unknown): void {
    const m = s.match;
    if (!m || !(EMOTES as readonly unknown[]).includes(id)) return;
    const now = Date.now();
    if (now - s.lastEmote < 1500) return;
    s.lastEmote = now;
    this.broadcast(m, { t: 'emote', seat: s.seat, id: id as (typeof EMOTES)[number] });
  }
}
