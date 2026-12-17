/**
 * 서버 없이 기기 안에서 돌리는 연습 판(나머지 자리는 봇, 보상 없음). 판 방식(개인전·팀전)과 판을 고를 수 있다.
 * 서버(server/game-server.ts)와 같은 메시지를 내보내서 판 화면은 온라인과 똑같이 쓴다.
 */
import { botAction, fallbackAction } from '../shared/ai.ts';
import { deckOf } from '../shared/deck.ts';
import { botLook, lookOf, type Look } from '../shared/deco.ts';
import { averageLevel, botDeck, botName, botTeam, shuffle } from '../shared/match.ts';
import { MODES, boardFor, type ModeId } from '../shared/data.ts';
import { BATTLE_SECONDS, QUICK_PICK_MS, TURN_SECONDS, animMs, quickBattle, type BoardPick, type ClientMsg, type SeatInfo, type ServerMsg } from '../shared/protocol.ts';
import { teamOf, type Profile } from '../shared/progression.ts';
import { act, createGame, eventFor, resultPlace, viewFor, waitingSeats, type Action, type GameEvent, type GameState } from '../shared/rules.ts';

const BOT_THINK_MS = 700;
const rand = (n: number) => Math.floor(Math.random() * n);

export class LocalMatch {
  readonly id = `local-${Date.now().toString(36)}`;
  private readonly state: GameState;
  private readonly seat: number;
  private readonly seats: SeatInfo[];
  private readonly profile: Profile;
  private readonly emit: (m: ServerMsg) => void;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private deadlineAt = 0;
  private deadlineKey: string | null = null;
  private ended = false;

  constructor(profile: Profile, emit: (m: ServerMsg) => void, mode: ModeId = 'solo', board: BoardPick = 'random') {
    this.profile = profile;
    this.emit = emit;
    const mine = teamOf(profile);
    const level = averageLevel([mine]);
    const used = new Set([profile.name]);
    const leads = new Set([mine[0].id]);
    const order = shuffle<boolean>(Array.from({ length: MODES[mode].seats }, (_, i) => i === 0), rand);
    this.seats = order.map((me, seat) => {
      const withLook = (look: Look) => (Object.keys(look).length ? { look } : {});
      if (me) return { seat, name: profile.name, bot: false, connected: true, team: mine, ...withLook(lookOf(profile, mine.map((t) => t.id))) };
      const team = botTeam(level, rand, leads);
      return { seat, name: botName(team, used), bot: true, connected: true, team, ...withLook(botLook(rand, team.map((t) => t.id))) };
    });
    this.seat = order.indexOf(true);
    const boardId = boardFor(mode, board, rand);
    // 카드 덱: 나는 고른 덱, AI 는 정해 둔 덱 가운데 하나
    this.state = createGame(this.seats.map((s, i) => ({ name: s.name, bot: s.bot, team: s.team, deck: i === this.seat ? deckOf(profile) : botDeck(rand) })), rand(2 ** 31), boardId, mode);
    this.schedule(0);
    setTimeout(() => this.emit({
      t: 'start', matchId: this.id, seat: this.seat, seats: this.seats, state: viewFor(this.state, this.seat),
      timeLeft: this.timeLeft(), practice: true,
    }), 0);
  }

  handle(msg: ClientMsg): void {
    if (this.ended) return;
    if (msg.t === 'act') {
      const err = this.apply(this.seat, msg.a);
      if (err) this.emit({ t: 'error', message: err });
    } else if (msg.t === 'leave') {
      this.stop();
      this.emit({ t: 'left' });
    } else if (msg.t === 'emote') {
      this.emit({ t: 'emote', seat: this.seat, id: msg.id });
    }
  }

  stop(): void {
    this.ended = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** 서버처럼 남의 카드 종류는 가린다 */
  private mine(events: GameEvent[]): GameEvent[] {
    return events.map((e) => eventFor(e, this.seat));
  }

  private timeLeft(): number {
    return this.deadlineAt ? Math.max(0, this.deadlineAt - Date.now()) : 0;
  }

  /** 봇 자리는 잠시 뒤, 내 자리는 제한 시간이 지나면 봇이 둔다. 전투 준비는 두 자리가 함께 기다린다 */
  private schedule(animDelay: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.ended) return;
    const waiting = waitingSeats(this.state);
    const mine = waiting.includes(this.seat);
    const bots = waiting.some((s) => s !== this.seat);
    const st = this.state;
    const key = st.phase === 'battle' && st.battle ? `battle:${st.battle.id}` : null;
    if (!mine) { this.deadlineAt = 0; this.deadlineKey = null; }
    else if (!key || key !== this.deadlineKey || !this.deadlineAt) {
      this.deadlineAt = Date.now() + animDelay + (key ? BATTLE_SECONDS : TURN_SECONDS) * 1000;
      this.deadlineKey = key;
    }
    const bot = this.state.players.map((p) => p.bot);
    const quick = !!st.battle && st.phase === 'battle' && quickBattle(bot, st.battle.a, st.battle.b);
    const botAt = bots ? Date.now() + animDelay + (quick ? QUICK_PICK_MS : BOT_THINK_MS) : Infinity;
    const at = Math.min(botAt, mine ? this.deadlineAt : Infinity);
    if (at === Infinity) return;
    this.timer = setTimeout(() => this.auto(), Math.max(0, at - Date.now()));
  }

  private auto(): void {
    if (this.ended) return;
    const waiting = waitingSeats(this.state);
    const seat = waiting.find((s) => s !== this.seat) ?? (Date.now() >= this.deadlineAt - 20 ? waiting[0] : undefined);
    if (seat === undefined) { this.schedule(0); return; }
    this.apply(seat, botAction(this.state, seat), true);
  }

  private apply(seat: number, a: Action, auto = false): string | null {
    const r = act(this.state, seat, a);
    if (!r.ok) {
      const fb = fallbackAction(this.state);
      if (auto && JSON.stringify(fb) !== JSON.stringify(a)) this.apply(seat, fb, true);
      return r.error;
    }
    if (this.state.phase === 'ended') {
      this.deadlineAt = 0;
      this.ended = true;
      if (this.timer) clearTimeout(this.timer);
      this.emit({ t: 'events', events: this.mine(r.events), state: viewFor(this.state, this.seat), timeLeft: 0 });
      const ranking = this.state.ranking!;
      this.emit({ t: 'result', ranking, coins: 0, place: resultPlace(this.state, this.seat), profile: this.profile });
    } else {
      this.schedule(animMs(r.events, this.state.players.map((p) => p.bot)));
      this.emit({ t: 'events', events: this.mine(r.events), state: viewFor(this.state, this.seat), timeLeft: this.timeLeft() });
    }
    return null;
  }
}
