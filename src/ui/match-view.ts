/**
 * 판 화면: 위쪽 4팀 정보, 가운데 보드(Phaser), 아래쪽 내 카드와 행동 버튼.
 *
 * 서버가 보낸 이벤트 묶음을 차례대로 연출한다(큐). 연출하는 동안 HUD는 이벤트마다 조금씩 바뀌고
 * (view-state.ts), 묶음이 끝나면 서버가 보낸 상태로 맞춘다. 행동 버튼은 연출이 끝난 뒤에만 켜진다.
 */
import type { BoardScene } from '../game/BoardScene.ts';
import { applyEvent } from '../game/view-state.ts';
import type { NetStatus } from '../net/connection.ts';
import { expectedAttack } from '../shared/ai.ts';
import { BOARDS, CHARACTERS, ITEMS, MONSTERS, TILE_NAMES, charStats, type ItemId } from '../shared/data.ts';
import { MONSTER_COINS, PLACE_COINS, WIN_COINS } from '../shared/progression.ts';
import { EMOTES, TURN_SECONDS, type ClientMsg, type EmoteId, type SeatInfo, type ServerMsg } from '../shared/protocol.ts';
import { MAX_ROUNDS, itemBlockReason, type GameEvent, type GameView, type PlayerState } from '../shared/rules.ts';
import { el, setText } from './dom.ts';
import { showModal, toast } from './modal.ts';
import { showBattle, showMoveDie } from './overlays.ts';
import { cardIcon, hasArt, icon, portrait } from './pics.ts';
import { EMOTE_TEXT, PLACE_LABEL, TILE_HELP, faceInfo } from './texts.ts';
import { SEAT_CSS, wait } from './theme.ts';

export interface MatchHost {
  send(msg: ClientMsg): boolean;
  endMatch(): void;
}

type StartMsg = Extract<ServerMsg, { t: 'start' }>;
type EventsMsg = Extract<ServerMsg, { t: 'events' }>;
type ResultMsg = Extract<ServerMsg, { t: 'result' }>;
type Job = { t: 'events'; events: GameEvent[]; state: GameView; deadline: number } | { t: 'result'; msg: ResultMsg };

const PUSH_TEXT = { slip: '미끄러졌다!', banana: '바나나에 미끄러졌다!', lose: '밀려났다!' } as const;

interface Chip { root: HTMLElement; hpFill: HTMLElement; hpText: HTMLElement; cards: HTMLElement; info: HTMLElement; badge: HTMLElement; emote: HTMLElement }

export class MatchView {
  readonly id: string;
  readonly local: boolean;
  private readonly host: MatchHost;
  private readonly root: HTMLElement;
  private readonly seat: number;
  private readonly practice: boolean;
  private seats: SeatInfo[];
  /** 화면에 보이는 상태(연출 중에 조금씩 바뀐다) */
  private view: GameView;
  /** 서버가 마지막으로 보낸 상태 */
  private final: GameView;
  private deadline: number;
  private queue: Job[] = [];
  private playing = false;
  private awaiting = false;
  private destroyed = false;
  private scene: BoardScene | null = null;
  private ended = false;
  private tick: ReturnType<typeof setInterval>;

  // DOM
  private chips: Chip[] = [];
  private roundEl!: HTMLElement;
  private field!: HTMLElement;
  private fx!: HTMLElement;
  private logEl!: HTMLElement;
  private bannerEl!: HTMLElement;
  private netEl!: HTMLElement;
  private hand!: HTMLElement;
  private action!: HTMLElement;
  private timerFill!: HTMLElement;
  private timerText!: HTMLElement;
  private pop!: HTMLElement;
  private popSlot = -1;

  constructor(root: HTMLElement, host: MatchHost, start: StartMsg, local: boolean) {
    this.root = root;
    this.host = host;
    this.local = local;
    this.id = start.matchId;
    this.seat = start.seat;
    this.seats = start.seats;
    this.practice = start.practice;
    this.view = structuredClone(start.state);
    this.final = start.state;
    this.deadline = Date.now() + start.timeLeft;
    this.build();
    this.renderAll();
    void import('../game/board-game.ts')
      .then((m) => m.startBoard(this.field, { view: this.final, art: hasArt(), onTileTap: (id) => this.onTileTap(id) }))
      .then((scene) => {
        if (this.destroyed) return;
        this.scene = scene;
        scene.sync(this.final);
        void this.pump();
      })
      .catch((err) => { console.error(err); toast('보드를 불러오지 못했습니다'); });
    this.tick = setInterval(() => this.updateTimer(), 200);
  }

  destroy(): void {
    this.destroyed = true;
    clearInterval(this.tick);
    this.root.hidden = true;
    this.root.replaceChildren();
    void import('../game/board-game.ts').then((m) => m.stopBoard());
  }

  // ── 서버 메시지 ────────────────────────────────────
  onEvents(m: EventsMsg): void {
    this.awaiting = false;
    this.queue.push({ t: 'events', events: m.events, state: m.state, deadline: Date.now() + m.timeLeft });
    void this.pump();
  }

  onResult(m: ResultMsg): void {
    this.queue.push({ t: 'result', msg: m });
    void this.pump();
  }

  /** 다시 접속했을 때: 연출 없이 서버 상태로 맞춘다 */
  resume(m: StartMsg): void {
    this.queue = [];
    this.seats = m.seats;
    this.view = structuredClone(m.state);
    this.final = m.state;
    this.deadline = Date.now() + m.timeLeft;
    this.awaiting = false;
    this.scene?.sync(m.state);
    this.renderAll();
  }

  onSeats(seats: SeatInfo[]): void {
    this.seats = seats;
    this.renderPlayers();
  }

  onError(): void {
    this.awaiting = false;
    this.renderControls();
  }

  setNet(s: NetStatus): void {
    this.netEl.hidden = this.local || s === 'online' || this.ended;
  }

  onEmote(seat: number, id: EmoteId): void {
    const chip = this.chips[seat];
    if (!chip) return;
    chip.emote.replaceChildren(icon(`emote_${id}`, '', 30), el('span', {}, EMOTE_TEXT[id]));
    chip.emote.classList.remove('show');
    void chip.emote.offsetWidth;
    chip.emote.classList.add('show');
  }

  // ── 화면 만들기 ────────────────────────────────────
  private build(): void {
    const r = this.root;
    r.replaceChildren();
    r.hidden = false;
    this.roundEl = el('div', { class: 'm-round' });
    const emoteBtn = el('button', { type: 'button', class: 'btn small' }, '이모트');
    emoteBtn.addEventListener('click', () => this.openEmotes());
    const leaveBtn = el('button', { type: 'button', class: 'btn small ghost' }, '나가기');
    leaveBtn.addEventListener('click', () => this.confirmLeave());
    const head = el('div', { class: 'm-head' }, this.roundEl, el('div', { class: 'grow' }), emoteBtn, leaveBtn);

    const players = el('div', { class: 'm-players' });
    this.chips = this.seats.map((s) => {
      const hpFill = el('i');
      const hpText = el('span');
      const cards = el('div', { class: 'chip-cards' });
      const info = el('div', { class: 'chip-info' });
      const badge = el('div', { class: 'chip-badge' });
      const emote = el('div', { class: 'chip-emote' });
      const root = el('button', { type: 'button', class: `chip${s.seat === this.seat ? ' me' : ''}`, style: `--c:${SEAT_CSS[s.seat]}` },
        el('div', { class: 'chip-top' }, portrait(s.team[0].id, 26), el('div', { class: 'chip-name' }, s.seat === this.seat ? `${s.name} (나)` : s.bot ? s.name.replace(/^AI /, '') : s.name)),
        el('div', { class: 'hp' }, hpFill, hpText),
        el('div', { class: 'chip-bot' }, cards, info),
        badge, emote,
      );
      root.addEventListener('click', () => this.showTeam(s.seat));
      players.append(root);
      return { root, hpFill, hpText, cards, info, badge, emote };
    });

    this.field = el('div', { class: 'm-field' });
    this.fx = el('div', { class: 'm-fx' });
    this.logEl = el('div', { class: 'm-log' });
    this.bannerEl = el('div', { class: 'm-banner' });
    this.netEl = el('div', { class: 'm-net' }, '연결이 끊겼습니다 · 다시 연결하는 중… (그동안 AI가 대신 둡니다)');
    this.netEl.hidden = true;
    const fieldWrap = el('div', { class: 'm-field-wrap' }, this.field, this.fx, this.logEl, this.bannerEl, this.netEl);

    this.hand = el('div', { class: 'm-hand' });
    this.action = el('div', { class: 'm-action' });
    this.timerFill = el('i');
    this.timerText = el('span');
    this.pop = el('div', { class: 'card-pop' });
    this.pop.hidden = true;
    const controls = el('div', { class: 'm-controls' }, this.pop,
      el('div', { class: 'm-row' }, this.hand, this.action),
      el('div', { class: 'm-timer' }, this.timerFill, this.timerText));
    r.append(head, players, fieldWrap, controls);
    r.addEventListener('click', (e) => {
      if (!this.pop.hidden && !(e.target as HTMLElement).closest('.card-pop, .card-btn')) this.closePop();
    });
  }

  private renderAll(): void {
    this.renderPlayers();
    this.renderControls();
  }

  private renderPlayers(): void {
    const v = this.view;
    const b = BOARDS[v.board];
    setText(this.roundEl, `${Math.min(v.round, MAX_ROUNDS)} / ${MAX_ROUNDS} 라운드${this.practice ? (this.local ? ' · 오프라인 연습' : ' · 연습') : ''}`);
    v.players.forEach((p, i) => {
      const c = this.chips[i];
      const s = this.seats[i];
      c.root.classList.toggle('turn', v.phase !== 'ended' && v.turn === i);
      c.root.classList.toggle('done', p.finished);
      c.hpFill.style.width = `${Math.max(0, (p.hp / p.maxHp) * 100)}%`;
      c.hpFill.classList.toggle('low', p.hp <= p.maxHp * 0.3);
      setText(c.hpText, `${Math.max(0, p.hp)}/${p.maxHp}`);
      const n = p.hand.length;
      if (c.cards.childElementCount !== n) c.cards.replaceChildren(...Array.from({ length: n }, () => el('i')));
      setText(c.info, p.finished ? '골인!' : `남은 ${b.dist[p.tile]}칸`);
      const badges: string[] = [];
      if (s.bot) badges.push('AI');
      else if (!s.connected) badges.push('끊김');
      if (p.skip > 0 && !p.finished) badges.push(`쉼 ${p.skip}`);
      setText(c.badge, badges.join(' · '));
      c.badge.hidden = !badges.length;
    });
  }

  private me(): PlayerState | GameView['players'][number] { return (this.playing ? this.view : this.final).players[this.seat]; }

  private canAct(): boolean {
    const f = this.final;
    return !this.playing && !this.awaiting && !this.ended && f.phase !== 'ended' && f.turn === this.seat && !this.queue.length;
  }

  private renderControls(): void {
    const f = this.final;
    const mine = this.canAct();
    // 카드
    const hand = this.me().hand;
    this.hand.replaceChildren(...hand.map((item, slot) => {
      if (!item) return el('div');
      const auto = ITEMS[item].auto;
      const blocked = !mine || f.phase !== 'act' || itemBlockReason(f, this.seat, slot) !== null;
      const btn = el('button', { type: 'button', class: `card-btn${blocked ? ' dim' : ''}${auto ? ' auto' : ''}${this.popSlot === slot ? ' sel' : ''}` },
        cardIcon(item, 30), el('span', {}, ITEMS[item].name));
      btn.addEventListener('click', () => this.openCard(slot));
      return btn;
    }));
    if (!hand.length) this.hand.append(el('div', { class: 'hand-empty' }, '카드 없음'));

    // 행동
    this.action.replaceChildren();
    this.scene?.highlight(null);
    if (this.ended || f.phase === 'ended') {
      this.action.append(el('div', { class: 'wait-text' }, '경기 끝'));
    } else if (mine && f.phase === 'branch' && f.pending) {
      this.renderBranch();
    } else if (mine) {
      const roll = el('button', { type: 'button', class: 'btn primary roll' }, '주사위 굴리기');
      roll.addEventListener('click', () => this.sendAct({ t: 'act', a: { t: 'roll' } }));
      this.action.append(roll);
    } else {
      const who = this.seats[f.turn];
      const text = this.playing ? '…' : f.turn === this.seat ? '처리 중…' : `${who.name}의 차례`;
      this.action.append(el('div', { class: 'wait-text', style: `--c:${SEAT_CSS[f.turn]}` }, text));
    }
    this.updateTimer();
    if (this.popSlot >= 0) this.openCard(this.popSlot, true);
  }

  private renderBranch(): void {
    const f = this.final;
    const pend = f.pending!;
    const b = BOARDS[f.board];
    const gate = b.tiles[pend.options[1]];
    const m = gate?.monster ? MONSTERS[gate.monster] : null;
    const atk = expectedAttack(f.players[this.seat] as unknown as PlayerState);
    const main = el('button', { type: 'button', class: 'btn branch' }, el('b', {}, '본길'), el('small', {}, `안전하게 ${pend.steps}칸`));
    main.addEventListener('click', () => this.sendAct({ t: 'act', a: { t: 'branch', choice: 0 } }));
    const short = el('button', { type: 'button', class: 'btn branch short' }, el('b', {}, '지름길'),
      el('small', {}, m ? `${m.name}(체력 ${m.hp}) 이기면 8칸 이득 · 내 공격 평균 ${atk.toFixed(1)}` : '지름길'));
    short.addEventListener('click', () => this.sendAct({ t: 'act', a: { t: 'branch', choice: 1 } }));
    // 보드 위에 띄운다(아래 영역 높이가 바뀌면 보드가 다시 그려지므로)
    this.action.append(el('div', { class: 'wait-text' }, '갈림길!'), el('div', { class: 'branch-box' }, el('b', { class: 'branch-q' }, `어느 길로 갈까요? 남은 이동 ${pend.steps}칸`), main, short));
    this.scene?.highlight(pend.options);
  }

  private updateTimer(): void {
    const f = this.final;
    const left = Math.max(0, this.deadline - Date.now());
    const humanTurn = f.phase !== 'ended' && !this.ended && !this.seats[f.turn]?.bot && left > 0 && !this.playing && !this.queue.length;
    const show = humanTurn && left <= TURN_SECONDS * 1000 + 500;
    const ratio = Math.min(1, left / (TURN_SECONDS * 1000));
    this.timerFill.style.width = show ? `${ratio * 100}%` : '0%';
    this.timerFill.classList.toggle('low', ratio < 0.3);
    setText(this.timerText, show ? `${f.turn === this.seat ? '남은 시간' : this.seats[f.turn].name} ${Math.ceil(left / 1000)}초` : '');
  }

  private sendAct(msg: ClientMsg): void {
    if (!this.canAct()) return;
    this.closePop();
    // 오프라인 연습은 답이 바로 오므로 보내기 전에 기다림 표시를 켠다
    this.awaiting = true;
    if (!this.host.send(msg)) this.awaiting = false;
    this.renderControls();
  }

  // ── 카드 ──────────────────────────────────────────
  private openCard(slot: number, refresh = false): void {
    const item = this.me().hand[slot] as ItemId | null;
    if (!item) { this.closePop(); return; }
    if (!refresh && this.popSlot === slot && !this.pop.hidden) { this.closePop(); return; }
    this.popSlot = slot;
    const def = ITEMS[item];
    const reason = this.canAct() ? itemBlockReason(this.final, this.seat, slot) : '내 차례에 주사위를 굴리기 전에만 쓸 수 있습니다';
    const body = el('div', { class: 'pop-body' }, cardIcon(item, 40), el('div', {}, el('b', {}, def.auto ? `${def.name} (자동)` : def.name), el('p', {}, def.desc)));
    const use = el('button', { type: 'button', class: 'btn primary' }, '사용');
    if (reason) use.disabled = true;
    use.addEventListener('click', () => this.sendAct({ t: 'act', a: { t: 'item', slot } }));
    this.pop.replaceChildren(body, reason ? el('div', { class: 'pop-why' }, reason) : use);
    this.pop.hidden = false;
    for (const [i, c] of [...this.hand.children].entries()) c.classList.toggle('sel', i === slot);
  }

  private closePop(): void {
    this.pop.hidden = true;
    this.popSlot = -1;
    for (const c of this.hand.children) c.classList.remove('sel');
  }

  // ── 연출 ──────────────────────────────────────────
  private async pump(): Promise<void> {
    if (this.playing || !this.scene) return;
    this.playing = true;
    this.renderControls();
    while (this.queue.length && !this.destroyed) {
      const job = this.queue.shift()!;
      if (job.t === 'result') { await this.showResult(job.msg); continue; }
      // 뒤처졌거나 화면이 꺼져 있으면 연출을 건너뛴다
      const skip = document.hidden || this.queue.filter((j) => j.t === 'events').length >= 2;
      const speed = this.queue.length ? 1.6 : 1;
      for (const e of job.events) {
        if (this.destroyed) return;
        if (!skip) {
          try { await this.play(e, speed); } catch (err) { console.error(err); }
        }
        applyEvent(this.view, e);
        this.renderPlayers();
      }
      this.view = structuredClone(job.state);
      this.final = job.state;
      this.deadline = job.deadline;
      this.scene.sync(job.state);
      this.renderPlayers();
    }
    this.playing = false;
    if (!this.destroyed) this.renderControls();
  }

  private name(seat: number): string { return this.seats[seat]?.name ?? '?'; }

  private log(text: string): void {
    this.logEl.textContent = text;
    this.logEl.classList.remove('show');
    void this.logEl.offsetWidth;
    this.logEl.classList.add('show');
  }

  private banner(text: string, ms = 1100): void {
    this.bannerEl.textContent = text;
    this.bannerEl.classList.remove('show');
    void this.bannerEl.offsetWidth;
    this.bannerEl.classList.add('show');
    this.bannerEl.style.animationDuration = `${ms}ms`;
  }

  private async play(e: GameEvent, speed: number): Promise<void> {
    const sc = this.scene!;
    const ms = (n: number) => n / speed;
    switch (e.e) {
      case 'turn':
        sc.setTurn(e.seat);
        if (e.seat === this.seat) { this.banner('내 차례!'); navigator.vibrate?.(30); }
        break;
      case 'skip':
        sc.floatSeat(e.seat, '쉬는 중…', '#cfe6ff');
        this.log(`${this.name(e.seat)}: 이번 턴은 쉽니다`);
        await wait(ms(600));
        break;
      case 'roll':
        await showMoveDie(this.fx, e.die, e.total, this.name(e.seat), SEAT_CSS[e.seat], ms(900));
        break;
      case 'move':
        await sc.move(e.seat, e.path, ms(180));
        break;
      case 'branch':
        this.log(`${this.name(e.seat)}: 갈림길!`);
        break;
      case 'push':
        sc.floatSeat(e.seat, PUSH_TEXT[e.reason], '#ffd0a0');
        await sc.push(e.seat, e.path, ms(150));
        await wait(ms(300));
        break;
      case 'boost':
        sc.floatSeat(e.seat, '물살!', '#7ff0ff');
        await wait(ms(300));
        break;
      case 'tile': {
        const t = BOARDS[this.final.board].tiles[e.tile];
        if (e.heal) sc.floatSeat(e.seat, `+${e.heal}`, '#7dff9a');
        else if (e.extra) sc.floatSeat(e.seat, '한 번 더!', '#ffffff');
        else if (t.type === 'slip') sc.floatSeat(e.seat, '안 미끄러짐!', '#ffffff');
        await wait(ms(300));
        break;
      }
      case 'draw':
        if (e.full) sc.floatSeat(e.seat, '카드가 가득!', '#ffd84a');
        else sc.floatSeat(e.seat, e.item ? `+${ITEMS[e.item].name}` : '카드 +1', '#ffd84a');
        await wait(ms(400));
        break;
      case 'item':
        await this.playItem(e, ms);
        break;
      case 'trap':
        if (e.owner >= 0) sc.removeTrap(e.tile);
        this.log(e.needle ? `${this.name(e.seat)}: 바늘로 물풍선을 터뜨리고 빠져나왔다` : `${this.name(e.seat)}: 물풍선에 갇혀 ${e.turns}턴 쉰다`);
        await sc.trap(e.seat, e.needle, ms(700));
        break;
      case 'battle':
        sc.battle(e.tile, e.kind === 'pve', e.winner === 'a');
        await showBattle(this.fx, e, this.seats, SEAT_CSS, this.seat, ms(2200));
        break;
      case 'steal': {
        const what = e.items.every((x) => x) ? e.items.map((x) => ITEMS[x!].name).join(', ') : `${e.items.length}장`;
        sc.floatSeat(e.to, `카드 뺏기! (${what})`, '#ffd84a');
        this.log(`${this.name(e.to)} → ${this.name(e.from)}의 카드 ${what}을(를) 뺏었다`);
        await wait(ms(400));
        break;
      }
      case 'burn':
        sc.floatSeat(e.seat, `${ITEMS[e.item].name} 카드가 터졌다!`, '#ff9a9a');
        await wait(ms(400));
        break;
      case 'ko':
        this.log(`${this.name(e.seat)}: 기절! 쉼터로 돌아가 1턴 쉰다`);
        await sc.ko(e.seat, e.to, ms(1000));
        break;
      case 'finish':
        sc.hurrah(e.seat);
        this.banner(`${this.name(e.seat)} 골인!`, 1600);
        await wait(ms(800));
        break;
      case 'end':
        this.ended = true;
        if (e.reason === 'rounds') this.banner(`${MAX_ROUNDS}라운드 끝!`, 1600);
        await wait(ms(800));
        break;
      default:
        break;
    }
  }

  private async playItem(e: Extract<GameEvent, { e: 'item' }>, ms: (n: number) => number): Promise<void> {
    const sc = this.scene!;
    const who = this.name(e.seat);
    const name = ITEMS[e.item].name;
    switch (e.item) {
      case 'shoe':
        sc.floatSeat(e.seat, '신발! 이동 +3', '#7ff0ff');
        this.log(`${who}: 신발 카드(이동 +3)`);
        break;
      case 'ginseng':
        sc.floatSeat(e.seat, `산삼! +${e.heal ?? 0}`, '#7dff9a');
        this.log(`${who}: 산삼 카드(체력 +${e.heal ?? 0})`);
        break;
      case 'balloon':
        if (e.tile !== undefined) sc.placeTrap(e.tile, e.seat);
        sc.floatSeat(e.seat, '물풍선 설치!', '#9fd8ff');
        this.log(`${who}: 물풍선 함정을 놓았다`);
        break;
      case 'dart':
        this.log(`${who}: 다트 → ${this.name(e.target!)}${e.damage ? ` (피해 ${e.damage})` : ' (방패로 막음)'}`);
        await sc.dart(e.seat, e.target!, ms(700));
        sc.floatSeat(e.target!, e.damage ? `-${e.damage}` : '방패!', e.damage ? '#ff8a8a' : '#ffffff');
        return;
      case 'banana':
        this.log(`${who}: 바나나 → ${this.name(e.target!)}`);
        sc.floatSeat(e.seat, '바나나!', '#ffe14d');
        break;
      default:
        sc.floatSeat(e.seat, name, '#ffffff');
        break;
    }
    await wait(ms(700));
  }

  // ── 보드 칸 누르기 ─────────────────────────────────
  private onTileTap(id: number): void {
    const f = this.final;
    if (this.canAct() && f.phase === 'branch' && f.pending) {
      const i = f.pending.options.indexOf(id);
      if (i >= 0) { this.sendAct({ t: 'act', a: { t: 'branch', choice: i } }); return; }
    }
    const t = BOARDS[f.board].tiles[id];
    const m = t.monster ? MONSTERS[t.monster] : null;
    const here = f.players.filter((p) => p.tile === id).map((p) => p.name);
    toast(`${TILE_NAMES[t.type]}${m ? ` · ${m.name}(체력 ${m.hp})` : ''}: ${TILE_HELP[t.type]}${here.length ? ` · 여기: ${here.join(', ')}` : ''}`, 3200);
  }

  // ── 팝업 ──────────────────────────────────────────
  private showTeam(seat: number): void {
    const s = this.seats[seat];
    const lead = CHARACTERS[s.team[0].id].leader;
    const list = el('div', { class: 'team-info' });
    for (const [i, m] of s.team.entries()) {
      const def = CHARACTERS[m.id];
      const faces = charStats(m.id, m.level).faces.map((f) => {
        const fi = faceInfo(f);
        return el('span', { class: `face mini ${fi.cls}` }, fi.big);
      });
      list.append(el('div', { class: 'ti-row' }, portrait(m.id, 36),
        el('div', { class: 'ti-text' }, el('b', {}, `${i === 0 ? '리더 · ' : ''}${def.name} Lv.${m.level}`),
          el('div', { class: 'faces' }, ...faces), el('small', {}, `★ ${def.skill.name}: ${def.skill.desc}`))));
    }
    list.append(el('p', { class: 'ti-lead' }, `리더 능력 · ${lead.name}: ${lead.desc}`));
    showModal(s.name, list, [{ label: '닫기' }], { dismissable: true });
  }

  private openEmotes(): void {
    const box = el('div', { class: 'emote-grid' });
    const close = showModal('이모트', box, [], { dismissable: true });
    for (const id of EMOTES) {
      const b = el('button', { type: 'button', class: 'emote-btn' }, icon(`emote_${id}`, '', 40), el('span', {}, EMOTE_TEXT[id]));
      b.addEventListener('click', () => { close(); this.host.send({ t: 'emote', id }); });
      box.append(b);
    }
  }

  private confirmLeave(): void {
    if (this.ended) { this.host.endMatch(); return; }
    showModal('판에서 나갈까요?', '나가면 이번 판 보상을 받지 못하고, 남은 판은 AI가 대신 둡니다.', [
      { label: '계속하기', primary: true },
      { label: '나가기', danger: true, onClick: () => { if (!this.host.send({ t: 'leave' })) this.host.endMatch(); } },
    ]);
  }

  private async showResult(m: ResultMsg): Promise<void> {
    this.ended = true;
    this.renderControls();
    await wait(300);
    const f = this.final;
    const b = BOARDS[f.board];
    const rows = el('div', { class: 'result-list' });
    m.ranking.forEach((seat, i) => {
      const p = f.players[seat];
      const s = this.seats[seat];
      rows.append(el('div', { class: `rr${seat === this.seat ? ' me' : ''}`, style: `--c:${SEAT_CSS[seat]}` },
        el('b', { class: 'rr-place' }, PLACE_LABEL[i]), portrait(s.team[0].id, 32),
        el('div', { class: 'rr-name' }, s.name), el('div', { class: 'rr-info' }, p.finished ? '골인!' : `남은 ${b.dist[p.tile]}칸`)));
    });
    const st = f.players[this.seat].stats;
    const reward = this.local
      ? el('p', { class: 'reward' }, '오프라인 연습은 보상이 없습니다')
      : el('div', { class: 'reward' },
        el('div', { class: 'reward-coins' }, icon('coin', '₩', 22), el('b', {}, `+${m.coins}`)),
        el('small', {}, `순위 ${PLACE_COINS[m.place - 1] ?? 0} + 몬스터 ${st.monsters}×${MONSTER_COINS} + 배틀 승리 ${st.wins}×${WIN_COINS}${this.practice ? ' → 연습은 절반' : ''}`));
    const body = el('div', {}, rows, reward);
    showModal(m.place === 1 ? '1등! 축하합니다' : `${PLACE_LABEL[m.place - 1] ?? ''}`, body,
      [{ label: '로비로', primary: true, onClick: () => this.host.endMatch() }], { cls: 'result' });
  }
}
