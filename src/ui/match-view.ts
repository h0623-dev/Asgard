/**
 * 판 화면: 위쪽 팀 정보, 가운데 보드(Phaser), 아래쪽 내 카드·기술과 행동 버튼.
 *
 * 서버가 보낸 이벤트 묶음을 차례대로 연출한다(큐). 연출하는 동안 HUD는 이벤트마다 조금씩 바뀌고
 * (view-state.ts), 묶음이 끝나면 서버가 보낸 상태로 맞춘다. 행동 버튼은 연출이 끝난 뒤에만 켜진다.
 * 전투 카드·기술은 서버가 무작위로 정하므로 전투 때 고르는 창은 없다.
 */
import { sfx } from '../audio/sound.ts';
import type { BattleScene, StageInfo } from '../game/BattleScene.ts';
import type { BoardScene } from '../game/BoardScene.ts';
import { applyEvent } from '../game/view-state.ts';
import type { NetStatus } from '../net/connection.ts';
import { battleOdds } from '../shared/ai.ts';
import { BOARDS, CHARACTERS, ELEMENT_NAMES, ITEMS, MODES, POSITIONS, SIDE_NAMES, TILE_NAMES, charStats, type ItemId } from '../shared/data.ts';
import { KO_COINS, PLACE_COINS, TEAM_COINS, WIN_COINS } from '../shared/progression.ts';
import { tierOf } from '../shared/ranking.ts';
import { EMOTES, FIRST_BANNER_MS, FIRST_DIE_MS, QUICK_BATTLE_MS, QUICK_CLASH_MS, TURN_SECONDS, quickBattle, type ChatLine, type ClientMsg, type EmoteId, type SeatInfo, type ServerMsg } from '../shared/protocol.ts';
import type { FriendRel } from '../shared/friends.ts';
import type { DecoId } from '../shared/deco.ts';
import { block } from './blocks.ts';
import { ChatBox } from './chat-box.ts';
import { ChatHub, type SharedChats } from './chat-hub.ts';
import { MiniChat } from './mini-chat.ts';
import { bondChip } from './dex-ui.ts';
import { Coach, type CoachLink } from './coach.ts';
import {
  battleBase, flagCount, isTeamMode, isVersus, itemBlockReason, roundsOf, skillBlockReason, startOf, teamPower, waitingSeats, headStart,
  type GameEvent, type GameView, type PlayerView,
} from '../shared/rules.ts';
import { el, setText } from './dom.ts';
import { showModal, toast, type ModalAction } from './modal.ts';
import { openReport } from './report-ui.ts';
import type { ReportReason } from '../shared/report.ts';
import { soundToggles } from './sound-ui.ts';
import { showBattle, showClash, showFirstDie, showJudge, showMonFight, showMoveDice, showQuickBattle, type PopAt } from './overlays.ts';
import { monName, stageOf } from '../shared/story.ts';
import { openStage, playTalk, storyEndText, storyHud, storyResult } from './story-ui.ts';
import { cardIcon, hasArt, icon, plateName, portrait, uiIcon, uiPic } from './pics.ts';
import { DIE_REST, dieSrc, preloadDice } from './dice.ts';
import { EMOTE_TEXT, PLACE_LABEL, TILE_HELP, weatherShort, weatherText } from './texts.ts';
import { signed, tierPill } from './tier.ts';
import { SEAT_CSS, wait } from './theme.ts';

export interface MatchHost {
  send(msg: ClientMsg): boolean;
  endMatch(): void;
  /** 내 공개 번호(판 채팅에서 내 글 표시) */
  myUid(): string;
  /** 튜토리얼을 그만두거나 끝냈을 때 보상 설명(로비 문구와 같게) */
  tutorialNote?(): string;
  /** 그 사람과 나의 친구 사이(없으면 null) */
  friendRel(uid: string): FriendRel | null;
  /** 채팅이 막힌 때까지(신고 누적) */
  mutedUntil?(): number;
  /** 친구(귓속말)·길드 채팅 창(로비와 같이 쓴다) */
  readonly chats: SharedChats;
}

type StartMsg = Extract<ServerMsg, { t: 'start' }>;
type EventsMsg = Extract<ServerMsg, { t: 'events' }>;
type ResultMsg = Extract<ServerMsg, { t: 'result' }>;
type Job = { t: 'events'; events: GameEvent[]; state: GameView; deadline: number } | { t: 'result'; msg: ResultMsg } | { t: 'watchEnd'; ranking: number[] }
  | { t: 'first'; roll: { face: number; side: number } };

const PUSH_TEXT = { banana: '바나나에 미끄러졌다!', lose: '밀려났다!', fate: '운명에 밀려났다!', boss: '튕겨 나갔다!' } as const;
const FATE_TEXT = { lucky: '같은 수! 카드 2장', back3: '3칸 뒤로…', back6: '6칸 뒤로…', start: '출발점으로!' } as const;

interface Chip { root: HTMLElement; hpFill: HTMLElement; hpText: HTMLElement; gauge: HTMLElement; cards: HTMLElement; info: HTMLElement; badge: HTMLElement; emote: HTMLElement }

export class MatchView {
  readonly id: string;
  readonly local: boolean;
  private readonly host: MatchHost;
  private readonly root: HTMLElement;
  /** 내 자리(관전이면 -1) */
  private readonly seat: number;
  private readonly practice: boolean;
  /** 튜토리얼 판(기기 안, 안내 말풍선) */
  private readonly tutorial: boolean;
  private coach: Coach | null = null;
  /** 연출을 다 마쳤을 때(튜토리얼이 다음 안내로 넘어간다) */
  private idleHook: (() => void) | null = null;
  /** 관전(남의 판을 보기만 한다: 조작·카드·판 채팅 없음) */
  readonly watching: boolean;
  /** 이 판을 관전하는 사람 수 */
  private watchers: number;
  private watchEl!: HTMLElement;
  private seats: SeatInfo[];
  /** 자리마다 색 번호(theme.ts SEAT_CSS·SEAT_COLORS): 개인전은 자리 번호, 팀전은 편(0 빨강, 1 파랑) */
  private readonly tint: number[];
  /** 팀전인가 */
  private readonly team: boolean;
  /** 승패로 끝나는 판(팀전·1:1 대결) */
  private readonly versus: boolean;
  /** 화면에 보이는 상태(연출 중에 조금씩 바뀐다) */
  private view: GameView;
  /** 서버가 마지막으로 보낸 상태 */
  private final: GameView;
  private deadline: number;
  private queue: Job[] = [];
  private playing = false;
  /** 지금 전투가 밀어주기로 밀려 가다 만난 것인지(전투 화면 글) */
  private clashPushed = false;
  private awaiting = false;
  private destroyed = false;
  private scene: BoardScene | null = null;
  /** 보드 위 전투 무대(붐힐 에셋이 있을 때). 없으면 DOM 연출 */
  private stageOf: () => BattleScene | null = () => null;
  /** 보드 모듈을 받은 뒤에는 바로 부를 수 있게 들고 있는다(판을 닫을 때 화면을 숨기기 전에 장면부터 내린다) */
  private stopBoard: (() => void) | null = null;
  private ended = false;
  private mapBtn: HTMLButtonElement | null = null;
  private tick: ReturnType<typeof setInterval>;

  // DOM
  private chips: Chip[] = [];
  private roundEl!: HTMLElement;
  private weatherEl!: HTMLElement;
  private field!: HTMLElement;
  private fieldWrap!: HTMLElement;
  private fx!: HTMLElement;
  private logEl!: HTMLElement;
  private bannerEl!: HTMLElement;
  /** 나에게 일어난 일(갇힘·쉼·밀려남·카드 잃음 등)을 크게 알리는 창 */
  private alertEl!: HTMLElement;
  private netEl!: HTMLElement;
  private hand!: HTMLElement;
  private skills!: HTMLElement;
  private action!: HTMLElement;
  private prompt!: HTMLElement;
  private timerFill!: HTMLElement;
  private timerText!: HTMLElement;
  private pop!: HTMLElement;
  /** 열린 팝업: 카드 칸 번호 또는 기술(팀 자리) */
  private popKey: string | null = null;
  /** 판 채팅(다른 사람이 있는 온라인 판에서만) */
  /** 채팅 칸 4개: 전체(판 모두)·팀(우리 편)·친구·길드 */
  private hub: ChatHub | null = null;
  private matchBox: ChatBox | null = null;
  private sideBox: ChatBox | null = null;
  private chatPanel: HTMLElement | null = null;
  /** 채팅 창이 닫혀 있을 때 판 왼쪽 아래의 작은 투명 채팅 창 */
  private mini: MiniChat | null = null;
  private chatBtn: HTMLButtonElement | null = null;
  private chatUnread = 0;
  /** 이야기 판: 판 위 목표 칸, 싸움 뒤 제자리로 돌아갈 몬스터(내 말이 밀려난 뒤) */
  private storyBar: ReturnType<typeof storyHud> = null;
  private monBack: number | null = null;

  constructor(root: HTMLElement, host: MatchHost, start: StartMsg, local: boolean) {
    this.root = root;
    this.host = host;
    this.local = local;
    this.id = start.matchId;
    this.seat = start.seat;
    this.seats = start.seats;
    this.practice = start.practice;
    this.tutorial = start.tutorial === true;
    this.watching = start.watch === true;
    this.watchers = start.watchers ?? 0;
    this.view = structuredClone(start.state);
    this.final = start.state;
    this.deadline = Date.now() + start.timeLeft;
    this.tint = start.state.players.map((p) => p.side);
    this.team = isTeamMode(start.state);
    this.versus = isVersus(start.state);
    this.build();
    this.renderAll();
    this.introBanner();
    void import('../game/board-game.ts')
      .then((m) => {
        this.stageOf = m.battleStage;
        this.stopBoard = m.stopBoard;
        return m.startBoard(this.field, { view: this.final, art: hasArt(), me: this.seat, looks: this.final.players.map((p) => this.seats[p.seat]?.look), onTileTap: (id) => this.onTileTap(id) });
      })
      .then((scene) => {
        if (this.destroyed) return;
        this.scene = scene;
        scene.sync(this.final);
        void this.pump();
      })
      .catch((err) => { console.error(err); toast('보드를 불러오지 못했습니다'); });
    this.tick = setInterval(() => this.updateTimer(), 200);
  }

  /** 튜토리얼: 안내 말풍선을 붙이고, 연출이 끝날 때마다 알린다 */
  attachCoach(link: CoachLink & { idle(): void }): void {
    this.coach?.destroy();
    this.coach = new Coach(this.root, link);
    this.idleHook = () => link.idle();
    if (!this.playing && this.scene && !this.queue.length) link.idle();
  }

  destroy(): void {
    this.destroyed = true;
    clearInterval(this.tick);
    this.coach?.destroy();
    this.coach = null;
    this.idleHook = null;
    // 장면을 먼저 내린다: 화면을 숨기면 캔버스 크기가 바뀌는데, 그때 전투 무대가 남아 있으면 다시 그리려 한다
    if (this.stopBoard) this.stopBoard();
    else void import('../game/board-game.ts').then((m) => m.stopBoard());
    this.root.hidden = true;
    this.root.replaceChildren();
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

  /** 관전하던 판이 끝났다 */
  onWatchEnd(ranking: number[]): void {
    this.queue.push({ t: 'watchEnd', ranking });
    void this.pump();
  }

  /** 관전하는 사람 수 */
  onWatchers(n: number): void {
    this.watchers = n;
    this.paintWatchers();
  }

  private paintWatchers(): void {
    setText(this.watchEl, this.watchers > 0 ? `관전 ${this.watchers}` : '');
    this.watchEl.hidden = this.watchers === 0;
  }

  /** 다시 접속했을 때: 연출 없이 서버 상태로 맞춘다 */
  resume(m: StartMsg): void {
    this.queue = [];
    this.seats = m.seats;
    this.view = structuredClone(m.state);
    this.final = m.state;
    this.deadline = Date.now() + m.timeLeft;
    this.awaiting = false;
    this.watchers = m.watchers ?? 0;
    this.paintWatchers();
    this.closeStage();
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
    this.bubble(seat, [icon(`emote_${id}`, '', 30), el('span', {}, EMOTE_TEXT[id])], false);
  }

  /** 판 채팅 한 줄: 채팅 창에 넣고, 창이 닫혀 있으면 보낸 사람 칸 아래 말풍선과 채팅 단추의 숫자 */
  /** 친구·길드 글은 앱이 먼저 같이 쓰는 창에 넣었다(여기서는 숫자만) */
  onChat(line: ChatLine): void {
    if (!this.hub) return;
    if (line.ch === 'match' || line.ch === 'side') {
      const box = line.ch === 'side' ? this.sideBox : this.matchBox;
      if (!box || !box.add(line)) return;
      if (line.seat !== undefined) this.bubble(line.seat, [el('span', {}, line.ch === 'side' ? `(우리 편) ${line.text}` : line.text)], true);
    } else if (line.ch !== 'friend' && line.ch !== 'guild') return;
    this.hub.note(line, this.host.myUid());
    if (this.chatPanel?.hidden && !line.sys && line.uid !== this.host.myUid()) {
      this.chatUnread++;
      this.paintChatBtn();
    }
    this.mini?.refresh(true);
  }

  /** 친구 목록·길드가 바뀌었다: 열려 있는 채팅 칸을 새로 */
  refreshChat(): void {
    if (this.hub && this.chatPanel && !this.chatPanel.hidden) this.hub.mount();
  }

  private bubble(seat: number, content: Node[], say: boolean): void {
    const chip = this.chips[seat];
    if (!chip) return;
    chip.emote.replaceChildren(...content);
    chip.emote.classList.toggle('say', say);
    chip.emote.classList.remove('show');
    void chip.emote.offsetWidth;
    chip.emote.classList.add('show');
  }

  private paintChatBtn(): void {
    if (!this.chatBtn) return;
    const badge = this.chatBtn.querySelector('.tab-badge') as HTMLElement;
    badge.textContent = this.chatUnread > 99 ? '99+' : String(this.chatUnread);
    badge.hidden = this.chatUnread === 0;
  }

  private toggleChat(open = this.chatPanel?.hidden === true): void {
    if (!this.chatPanel || !this.hub) return;
    this.chatPanel.hidden = !open;
    this.chatBtn?.classList.toggle('on', open);
    if (open) {
      this.chatUnread = 0;
      this.paintChatBtn();
      this.hub.mount();
      this.hub.scrollDown();
    }
    if (this.mini) {
      this.mini.el.hidden = open;
      this.mini.refresh();
    }
  }

  /** 채팅 이름을 눌렀다: 차단·신고·친구 신청(앱이 친구·길드 창에서도 부른다) */
  nameMenu(l: ChatLine): void {
    if (l.uid === this.host.myUid() || !l.uid) return;
    const rel = this.host.friendRel(l.uid);
    const actions: ModalAction[] = [
      { label: '닫기', back: true },
      { label: '차단', danger: true, onClick: () => { block(l.uid, l.name); this.refreshBoxes(); toast(`${l.name}님을 차단했습니다`); } },
      { label: '신고', onClick: () => this.report(l, 'chat') },
    ];
    if (!rel) actions.push({ label: '친구 신청', primary: true, onClick: () => this.host.send({ t: 'friendAdd', uid: l.uid }) });
    if (rel === 'got') actions.push({ label: '친구 수락', primary: true, onClick: () => this.host.send({ t: 'friendAccept', uid: l.uid }) });
    const note = rel === 'friend' ? '친구입니다. ' : rel === 'sent' ? '친구 신청을 보냈어요. ' : '';
    showModal(l.name, `${note}차단하면 이 사람의 채팅 글과 부르기가 보이지 않습니다. 차단 목록은 이 기기에만 저장되고, 로비 오른쪽 위 정보 버튼에서 풀 수 있습니다.`, actions, { dismissable: true });
  }

  /** 차단이 바뀌었다: 채팅 창을 모두 다시 */
  private refreshBoxes(): void {
    this.matchBox?.refresh();
    this.sideBox?.refresh();
    this.host.chats.refresh();
    this.mini?.refresh();
  }

  /** 채팅 창: 이모트 줄 + 채팅 칸 4개(전체 = 판 모두, 팀 = 우리 편(팀전만), 친구 귓속말, 길드). 닫혀 있을 때는 작은 투명 창 */
  private buildChat(): HTMLElement[] {
    const team = this.team;
    const common = {
      myUid: () => this.host.myUid(),
      colorOf: (l: ChatLine) => (l.seat !== undefined ? SEAT_CSS[this.tint[l.seat] ?? l.seat] : undefined),
      mutedUntil: () => this.host.mutedUntil?.() ?? 0,
      onName: (l: ChatLine) => this.nameMenu(l),
      onSend: (text: string, ch: ChatLine['ch']) => this.host.send({ t: 'chat', ch, text }),
    };
    this.matchBox = new ChatBox({ ...common, placeholder: '이 판의 모두에게', channels: [{ id: 'match', label: '모두' }], empty: '이 판의 사람들끼리 이야기합니다.' });
    this.sideBox = new ChatBox({ ...common, placeholder: '우리 편에게', channels: [{ id: 'side', label: '우리 편' }], empty: '우리 편끼리만 보이는 채팅이에요.' });
    const chats = this.host.chats;
    this.hub = new ChatHub({
      all: () => ({ box: this.matchBox! }),
      team: () => ({ box: this.sideBox!, off: () => (team ? '' : '팀전(2:2·3:3)에서 우리 편끼리 이야기할 수 있어요') }),
      friend: () => chats.friendPane(),
      guild: () => chats.guildPane(),
    }, () => !!this.chatPanel && !this.chatPanel.hidden);
    const emotes = el('div', { class: 'm-chat-emotes' });
    for (const id of EMOTES) {
      const b = el('button', { type: 'button', class: 'emote-btn small' }, icon(`emote_${id}`, '', 26), el('span', {}, EMOTE_TEXT[id]));
      b.addEventListener('click', () => this.host.send({ t: 'emote', id }));
      emotes.append(b);
    }
    const close = el('button', { type: 'button', class: 'btn small ghost' }, '닫기');
    close.addEventListener('click', () => this.toggleChat(false));
    const panel = el('div', { class: 'm-chat' }, el('div', { class: 'row m-chat-head' }, el('b', {}, '채팅'), el('div', { class: 'grow' }), close), emotes, this.hub.el);
    panel.hidden = true;
    this.chatPanel = panel;
    this.hub.mount();
    this.mini = new MiniChat({
      boxes: () => [this.matchBox, this.sideBox, chats.friendBox, chats.guildBox],
      myUid: () => this.host.myUid(),
      unread: () => this.chatUnread,
      onOpen: (latest) => {
        // 가장 최근 글의 칸에 안 읽은 글이 있으면 그 칸으로 연다
        if (latest && this.hub?.unreadOf(latest)) this.hub.select(latest);
        this.toggleChat(true);
      },
    });
    return [panel, this.mini.el];
  }

  // ── 화면 만들기 ────────────────────────────────────
  private build(): void {
    const r = this.root;
    r.replaceChildren();
    r.hidden = false;
    this.roundEl = el('div', { class: 'm-round' });
    this.weatherEl = el('div', { class: 'm-weather' });
    // 온라인 판: 채팅 창(이모트 포함, 친구·길드 채팅도 된다). 기기 안에서 도는 연습·튜토리얼과 관전: 이모트만
    const chatOn = !this.local && !this.watching;
    const emoteBtn = el('button', { type: 'button', class: 'icon-btn small m-chatbtn', 'aria-label': chatOn ? '채팅' : '이모트' }, icon('emote_hi', chatOn ? '채팅' : '이모트', 22), el('i', { class: 'tab-badge', hidden: '' }));
    if (chatOn) {
      this.chatBtn = emoteBtn;
      emoteBtn.addEventListener('click', () => this.toggleChat());
    } else emoteBtn.addEventListener('click', () => this.openEmotes());
    const soundBtn = el('button', { type: 'button', class: 'icon-btn small', 'aria-label': '소리' }, uiIcon('speaker', '소리'));
    soundBtn.addEventListener('click', () => showModal('소리', soundToggles(), [{ label: '닫기', primary: true }], { dismissable: true }));
    const leaveBtn = el('button', { type: 'button', class: 'icon-btn small exit', 'aria-label': this.watching ? '관전 끝' : '나가기' }, uiIcon('exit', this.watching ? '끝' : '나가기'));
    leaveBtn.addEventListener('click', () => this.confirmLeave());
    const mySide = this.final.players[this.seat]?.side ?? 0;
    const sideTag = this.watching ? el('div', { class: 'm-side watch' }, '관전 중')
      : this.team ? el('div', { class: 'm-side', style: `--c:${SEAT_CSS[mySide]}` }, SIDE_NAMES[mySide]) : el('span');
    this.watchEl = el('div', { class: 'm-watchers', title: '이 판을 관전하는 사람 수' });
    this.paintWatchers();
    const head = el('div', { class: 'm-head' }, this.roundEl, sideTag, this.weatherEl, this.watchEl, el('div', { class: 'grow' }), soundBtn,
      this.watching ? el('span') : emoteBtn, leaveBtn);

    // 팀전은 편끼리 모아 보여 준다(자리 번호는 편이 번갈아 있다)
    const players = el('div', { class: `m-players n${this.seats.length}${this.team ? ' teams' : ''}` });
    this.chips = this.seats.map((s) => {
      const hpFill = el('i');
      const hpText = el('span');
      const gauge = el('i');
      const cards = el('div', { class: 'chip-cards' });
      const info = el('div', { class: 'chip-info' });
      const badge = el('div', { class: 'chip-badge' });
      const emote = el('div', { class: 'chip-emote' });
      const tint = this.tint[s.seat] ?? s.seat;
      const order = this.team ? tint * 10 + s.seat : s.seat;
      const ally = this.team && s.seat !== this.seat && tint === this.tint[this.seat];
      const root = el('button', { type: 'button', class: `chip${s.seat === this.seat ? ' me' : ''}${ally ? ' ally' : ''}`, style: `--c:${SEAT_CSS[tint]};order:${order}` },
        el('div', { class: 'chip-top' }, portrait(s.team[0].id, 26, '', tint), el('div', { class: 'chip-name' }, plateName(s.seat === this.seat ? `${s.name} (나)` : s.bot ? s.name.replace(/^AI /, '') : s.name, s.look?.plate))),
        el('div', { class: 'hp' }, hpFill, hpText),
        el('div', { class: 'gauge' }, gauge),
        el('div', { class: 'chip-bot' }, cards, info),
        badge, emote,
      );
      root.addEventListener('click', () => this.showTeam(s.seat));
      players.append(root);
      return { root, hpFill, hpText, gauge, cards, info, badge, emote };
    });

    // 이야기 판: 자리 칸 옆에 목표 칸(단계·남은 턴·별 조건·보스 체력)
    if (this.final.story) {
      this.storyBar = storyHud(this.final.story.stage);
      if (this.storyBar) { players.classList.add('story'); players.append(this.storyBar.el); }
    }

    this.field = el('div', { class: 'm-field' });
    this.fx = el('div', { class: 'm-fx' });
    this.logEl = el('div', { class: 'm-log' });
    this.bannerEl = el('div', { class: 'm-banner' });
    this.alertEl = el('div', { class: 'm-alert' });
    this.netEl = el('div', { class: 'm-net' }, '연결이 끊겼습니다 · 다시 연결하는 중… (그동안 AI가 대신 둡니다)');
    this.netEl.hidden = true;
    // 전체 지도 보기 ↔ 말 따라가기
    const mapBtn = el('button', { type: 'button', class: 'm-mapbtn' }, '전체 지도');
    this.mapBtn = mapBtn;
    mapBtn.addEventListener('click', () => {
      if (!this.scene) return;
      const on = this.scene.toggleOverview();
      mapBtn.textContent = on ? '가까이 보기' : '전체 지도';
      mapBtn.classList.toggle('on', on);
    });
    const fieldWrap = el('div', { class: 'm-field-wrap' }, this.field, this.fx, this.logEl, this.bannerEl, this.alertEl, mapBtn, this.netEl);
    if (chatOn) fieldWrap.append(...this.buildChat());
    this.fieldWrap = fieldWrap;

    this.hand = el('div', { class: 'm-hand' });
    this.skills = el('div', { class: 'm-skills' });
    this.action = el('div', { class: 'm-action' });
    this.prompt = el('div', { class: 'm-prompt' });
    this.prompt.hidden = true;
    this.timerFill = el('i');
    this.timerText = el('span');
    this.pop = el('div', { class: 'card-pop' });
    this.pop.hidden = true;
    const controls = el('div', { class: 'm-controls' }, this.pop, this.prompt,
      el('div', { class: 'm-row' }, this.hand, this.action),
      this.skills,
      el('div', { class: 'm-timer' }, this.timerFill, this.timerText));
    r.append(head, players, fieldWrap, controls);
    r.addEventListener('click', (e) => {
      if (!this.pop.hidden && !(e.target as HTMLElement).closest('.card-pop, .card-btn, .skill-btn')) this.closePop();
    });
  }

  private renderAll(): void {
    this.renderPlayers();
    this.renderControls();
  }

  private renderPlayers(): void {
    const v = this.view;
    const b = BOARDS[v.board];
    const last = roundsOf(v);
    setText(this.roundEl, v.story ? `${Math.min(v.round, last)}/${last}턴 · 이야기` : `${Math.min(v.round, last)}/${last}R${this.tutorial ? ' · 튜토리얼' : this.practice ? ' · 연습' : ''}`);
    this.storyBar?.update(v);
    setText(this.weatherEl, weatherShort(v.weather));
    this.weatherEl.dataset.el = v.weather ?? '';
    v.players.forEach((p, i) => {
      const c = this.chips[i];
      const s = this.seats[i];
      c.root.classList.toggle('turn', v.phase !== 'ended' && v.turn === i);
      c.root.classList.toggle('done', p.finished);
      c.root.classList.toggle('out', p.out);
      c.hpFill.style.width = `${Math.max(0, (p.hp / p.maxHp) * 100)}%`;
      c.hpFill.classList.toggle('low', p.hp <= p.maxHp * 0.3);
      setText(c.hpText, `${Math.max(0, p.hp)}/${p.maxHp}`);
      c.gauge.style.width = `${p.gauge}%`;
      const n = p.hand.length;
      if (c.cards.childElementCount !== n) c.cards.replaceChildren(...Array.from({ length: n }, () => el('i')));
      setText(c.info, this.placeInfo(p, b.ring));
      const badges: string[] = [];
      if (s.bot) badges.push('AI');
      else if (!s.connected) badges.push('끊김');
      if (!p.out && !p.finished) {
        if (p.jail > 0) badges.push(`감옥 ${p.jail}`);
        if (p.skip > 0) badges.push(`쉼 ${p.skip}`);
        if (p.peace > 0) badges.push(`부엉이 ${p.peace}`);
        if (p.luck === 'hi') badges.push('행운');
        if (p.luck === 'lo') badges.push('먹구름');
      }
      setText(c.badge, badges.join(' · '));
      c.badge.hidden = !badges.length;
    });
  }

  private me(): PlayerView { return (this.playing ? this.view : this.final).players[this.seat]; }

  private canAct(): boolean {
    const f = this.final;
    return !this.playing && !this.awaiting && !this.ended && f.phase !== 'ended' && waitingSeats(f).includes(this.seat) && !this.queue.length;
  }

  /** 지금 쓸 수 있는 카드인지(못 쓰면 이유) */
  private cardReason(slot: number): string | null {
    const f = this.final;
    const item = f.players[this.seat].hand[slot];
    if (item && ITEMS[item].use === 'battle') return '전투 때 무작위로 나오는 카드입니다';
    if (!this.canAct()) return '내 차례에 쓸 수 있습니다';
    if (f.phase !== 'act') return '지금은 쓸 수 없습니다';
    return itemBlockReason(f, this.seat, slot);
  }

  private skillReason(idx: number): string | null {
    const f = this.final;
    if (CHARACTERS[f.players[this.seat].team[idx].id].skill.when === 'battle') return '게이지가 되면 전투 때 무작위로 나오는 기술입니다';
    if (!this.canAct()) return '내 차례에 쓸 수 있습니다';
    if (f.phase !== 'act') return '지금은 쓸 수 없습니다';
    return skillBlockReason(f, this.seat, idx);
  }

  private renderControls(): void {
    if (this.watching) { this.renderWatchControls(); return; }
    const f = this.final;
    const mine = this.canAct();
    const me = this.me();
    // 카드
    this.hand.replaceChildren(...me.hand.map((item, slot) => {
      if (!item) return el('div');
      const use = ITEMS[item].use;
      const blocked = this.cardReason(slot) !== null;
      const btn = el('button', { type: 'button', class: `card-btn u-${use}${blocked ? ' dim' : ''}${this.popKey === `c${slot}` ? ' sel' : ''}` },
        cardIcon(item, 28), el('span', {}, ITEMS[item].name));
      btn.addEventListener('click', () => this.openCard(slot));
      return btn;
    }));
    if (!me.hand.length) this.hand.append(el('div', { class: 'hand-empty' }, '카드 없음'));

    // 기술(팀 3명)
    const gauge = el('div', { class: 'sk-gauge' }, el('i', { style: `width:${me.gauge}%` }), el('span', {}, `기술 ${me.gauge}%`));
    this.skills.replaceChildren(gauge, ...me.team.map((m, idx) => {
      const sk = CHARACTERS[m.id].skill;
      const ok = this.skillReason(idx) === null;
      const btn = el('button', { type: 'button', class: `skill-btn w-${sk.when}${ok ? '' : ' dim'}${me.gauge >= sk.cost ? ' full' : ''}${this.popKey === `s${idx}` ? ' sel' : ''}` },
        portrait(m.id, 26, '', this.seat), el('span', { class: 'sk-text' }, el('span', {}, sk.name), el('small', {}, `${sk.cost}%`)));
      btn.addEventListener('click', () => this.openSkill(idx));
      return btn;
    }));

    // 행동
    this.action.replaceChildren();
    this.prompt.hidden = true;
    this.prompt.replaceChildren();
    this.scene?.highlight(null);
    this.scene?.danger(null);
    if (this.ended || f.phase === 'ended') {
      this.action.append(el('div', { class: 'wait-text' }, '경기 끝'));
    } else if (mine && f.phase === 'branch' && f.pending) {
      this.renderBranch();
    } else if (mine && f.phase === 'challenge' && f.challenge) {
      this.renderChallenge();
    } else if (mine) {
      const jailed = f.players[this.seat].jail > 0;
      const die = this.rollDie();
      const roll = el('button', { type: 'button', class: `btn primary roll${die ? ' has-die' : ''}` }, ...(die ? [die] : []),
        el('span', { class: 'roll-t' }, el('b', {}, jailed ? '탈출 주사위' : '주사위 굴리기'), jailed ? el('small', {}, '2개가 같은 수면 탈출') : ''));
      // 그림을 받지 못하면 주사위 없이 글자만
      die?.addEventListener('error', () => { die.remove(); roll.classList.remove('has-die'); });
      roll.addEventListener('click', () => this.sendAct({ t: 'act', a: { t: 'roll' } }));
      this.action.append(roll);
    } else {
      this.action.append(this.waitText());
    }
    this.updateTimer();
    if (this.popKey) this.reopenPop();
  }

  /** 관전: 카드·기술 대신 안내, 행동 칸에는 누구 차례인지 */
  private renderWatchControls(): void {
    const f = this.final;
    this.hand.replaceChildren(el('div', { class: 'hand-empty watch-note' }, '관전 중 · 카드는 보이지 않아요'));
    this.skills.replaceChildren();
    this.prompt.hidden = true;
    this.action.replaceChildren(this.ended || f.phase === 'ended' ? el('div', { class: 'wait-text' }, '경기 끝') : this.waitText());
    this.updateTimer();
  }

  /** 그 자리의 꾸미기 주사위(없으면 기본) */
  private diceOf(seat: number): DecoId | null {
    return this.seats[seat]?.look?.dice ?? null;
  }

  /** 굴리기 버튼의 주사위 그림: 내가 낀 꾸미기 주사위(판에서 굴릴 때 나오는 것과 같은 것, 없으면 기본 붐힐 주사위) */
  private rollDie(): HTMLImageElement | null {
    if (!hasArt()) return null;
    const skin = this.diceOf(this.seat);
    preloadDice(skin);
    const img = el('img', { class: 'roll-die', src: dieSrc(DIE_REST, skin), alt: '', draggable: 'false' });
    // 꾸미기 주사위 그림이 없으면 기본 주사위로 한 번 바꾼다(그것도 없으면 버튼이 그림을 뺀다)
    if (skin) img.addEventListener('error', (e) => { e.stopImmediatePropagation(); img.src = dieSrc(DIE_REST); }, { once: true });
    return img;
  }

  /** 판 위 주사위 창을 이 자리 말과 겹치지 않는 쪽에(말이 화면 아래쪽이면 위, 위쪽이면 아래) */
  private popAt(seat: number): PopAt {
    const y = this.scene?.seatScreenY(seat);
    if (y === null || y === undefined || !Number.isFinite(y)) return null;
    return y >= 0.45 ? 'top' : 'bottom';
  }

  /** 연출 중 행동 칸의 안내 글만 새로(차례가 바뀌거나 전투가 열리고 닫힐 때) */
  private refreshWait(): void {
    const cur = this.action.firstElementChild;
    if (this.playing && this.action.childElementCount === 1 && cur?.classList.contains('wait-text')) this.action.replaceChildren(this.waitText());
  }

  private waitText(): HTMLElement {
    const f = this.final;
    // 연출 중: 지금 그려지는 상태(view)로 누구 차례인지·누가 싸우는지(예전엔 '…'만 보여 무엇을 기다리는지 몰랐다)
    if (this.playing) {
      const v = this.view;
      if (v.phase === 'ended') return el('div', { class: 'wait-text' }, '경기 끝');
      if (v.phase === 'battle' && v.battle) return el('div', { class: 'wait-text' }, `전투! ${this.name(v.battle.a)} VS ${this.name(v.battle.b)}`);
      const me = v.turn === this.seat && !this.watching;
      return el('div', { class: 'wait-text', style: `--c:${SEAT_CSS[this.tint[v.turn]]}` }, me ? '내 차례!' : `${this.name(v.turn)}의 차례`);
    }
    const text = f.turn === this.seat ? '처리 중…' : `${this.name(f.turn)}의 차례`;
    return el('div', { class: 'wait-text', style: `--c:${SEAT_CSS[this.tint[f.turn]]}` }, text);
  }

  private showPrompt(...children: (HTMLElement | string)[]): void {
    this.prompt.className = 'm-prompt';
    this.prompt.replaceChildren(...children);
    this.prompt.hidden = false;
  }

  /** 갈림길: 어느 길로 갈지 */
  private renderBranch(): void {
    const f = this.final;
    const pend = f.pending!;
    const b = BOARDS[f.board];
    const preview = (first: number) => {
      const names: string[] = [];
      let id: number | undefined = first;
      for (let i = 0; i < 5 && id !== undefined; i++) {
        const t: (typeof b.tiles)[number] = b.tiles[id];
        if (t.type !== 'plain') names.push(t.type === 'warp' ? `통로 ${t.label}` : TILE_NAMES[t.type]);
        if (t.next.length !== 1) break;
        id = t.next[0];
      }
      return names.length ? names.join(' · ') : '평범한 길';
    };
    const buttons = pend.options.map((opt, i) => {
      const btn = el('button', { type: 'button', class: `btn branch${i ? ' alt' : ''}` }, el('b', {}, i === 0 ? '본길' : '샛길'), el('small', {}, preview(opt)));
      btn.addEventListener('click', () => this.sendAct({ t: 'act', a: { t: 'branch', choice: i } }));
      return btn;
    });
    this.action.append(el('div', { class: 'wait-text' }, '갈림길!'));
    this.showPrompt(el('b', { class: 'prompt-q' }, `어느 길로 갈까요? 남은 이동 ${pend.steps}칸`), el('small', { class: 'muted' }, '두 길은 길이가 같고, 밟는 칸이 다릅니다. 보드의 노란 칸을 눌러도 됩니다.'), ...buttons);
    this.scene?.highlight(pend.options);
  }

  /**
   * 지나가는 길의 상대: 덤빌까? 창을 띄우지 않는다. 판 위 상대 머리에 붐힐 '위험!' 글자와 빨간 화살표(BoardScene.danger),
   * 아래 조작칸은 통째로 한 줄 정보(상대 얼굴·이름·체력·이길 확률)와 붐힐 큰 버튼 두 개(덤비기!·지나가기)로 바뀐다.
   * 버튼에는 붐힐 로비 카드('협공배틀'·'일반모드')의 캐릭터 그림이 기울어 튀어나온다(사용자가 시안 B를 고름).
   * UI 키트가 없는 예전 에셋이면 같은 배치에 보통 버튼으로
   */
  private renderChallenge(): void {
    const f = this.final;
    const { foe, tile } = f.challenge!;
    const fp = f.players[foe];
    const odds = Math.round(battleOdds(f, this.seat, foe) * 100);
    const big = (cls: string, card: ItemId, pic: string, label: string, sub: (string | HTMLElement)[], kit: string, fight: boolean) => {
      const up = uiPic(kit);
      // 붐힐 로비 카드의 캐릭터 그림이 버튼 왼쪽에서 위로 튀어나온다. 없거나 못 받으면 카드 아이콘
      const src = uiPic(pic);
      const icon = cardIcon(card, 30);
      let art: HTMLElement = icon;
      if (src) {
        const im = el('img', { class: 'chal-pic', src, alt: '', draggable: 'false' });
        im.onerror = () => { b.classList.remove('has-pic'); im.replaceWith(icon); };
        art = im;
      }
      const b = el('button', {
        type: 'button', class: `btn chal-btn ${cls}${up ? ' kit' : ''}${src ? ' has-pic' : ''}`,
        style: up ? `--up:url("${up}");--dn:url("${uiPic(`${kit}_down`)}")` : '',
      }, art, el('span', {}, el('b', {}, label), el('small', {}, ...sub)));
      b.addEventListener('click', () => this.sendAct({ t: 'act', a: { t: 'challenge', fight } }));
      return b;
    };
    this.action.append(el('div', { class: 'wait-text' }, '덤빌까?'));
    this.showPrompt(
      el('div', { class: 'chal-rib' },
        portrait(battleBase(f, foe, 'def').char, 28, '', this.tint[foe]),
        el('b', {}, this.name(foe)),
        el('span', {}, `체력 ${fp.hp}/${fp.maxHp}`),
        el('em', { class: odds >= 50 ? 'good' : 'bad' }, `이길 확률 ${odds}%`)),
      el('div', { class: 'chal-row' },
        // 좁은 화면이면 '체력'을 빼고 한 줄로(.opt)
        big('primary go', 'balloon', 'pick_fight', '덤비기!', ['이기면 ', el('span', { class: 'opt' }, '체력 '), `-${teamPower(f.players[this.seat])}↑`], 'btn_start', true),
        big('pass', 'shoe', 'pick_pass', '지나가기', [`남은 ${f.move?.steps ?? ''}칸 계속`], 'btn_sky', false)));
    this.prompt.classList.add('chal');
    this.scene?.highlight([tile]);
    this.scene?.danger({ tile, seat: foe });
  }

  private updateTimer(): void {
    const f = this.final;
    const left = Math.max(0, this.deadline - Date.now());
    const waiting = f.phase === 'ended' || this.ended ? [] : waitingSeats(f).filter((s) => !this.seats[s]?.bot);
    const full = TURN_SECONDS * 1000;
    const show = waiting.length > 0 && left > 0 && !this.playing && !this.queue.length && left <= full + 500;
    const ratio = Math.min(1, left / full);
    this.timerFill.style.width = show ? `${ratio * 100}%` : '0%';
    this.timerFill.classList.toggle('low', ratio < 0.3);
    const label = waiting.includes(this.seat) ? '남은 시간' : waiting.map((s) => this.name(s)).join(', ');
    setText(this.timerText, show ? `${label} ${Math.ceil(left / 1000)}초` : '');
  }

  private sendAct(msg: ClientMsg): void {
    if (!this.canAct()) return;
    this.closePop();
    // 오프라인 연습은 답이 바로 오므로 보내기 전에 기다림 표시를 켠다
    this.awaiting = true;
    if (!this.host.send(msg)) this.awaiting = false;
    this.renderControls();
  }

  // ── 카드·기술 팝업 ──────────────────────────────────
  private reopenPop(): void {
    const k = this.popKey;
    if (!k) return;
    if (k[0] === 'c') this.openCard(Number(k.slice(1)), true);
    else this.openSkill(Number(k.slice(1)), true);
  }

  private openCard(slot: number, refresh = false): void {
    const item = this.me().hand[slot] as ItemId | null;
    if (!item) { this.closePop(); return; }
    const key = `c${slot}`;
    if (!refresh && this.popKey === key && !this.pop.hidden) { this.closePop(); return; }
    this.popKey = key;
    const def = ITEMS[item];
    const when = def.use === 'auto' ? '자동' : def.use === 'battle' ? '전투 카드(무작위)' : '내 차례 카드';
    const reason = def.use === 'auto' ? '필요할 때 저절로 쓰입니다' : this.cardReason(slot);
    const use = el('button', { type: 'button', class: 'btn primary' }, '사용');
    use.addEventListener('click', () => this.sendAct({ t: 'act', a: { t: 'item', slot } }));
    const body = el('div', { class: 'pop-body' }, cardIcon(item, 40), el('div', {}, el('b', {}, `${def.name} · ${when}`), el('p', {}, def.desc)));
    this.pop.replaceChildren(body, reason ? el('div', { class: 'pop-why' }, reason) : use);
    this.pop.hidden = false;
    this.markSel();
  }

  private openSkill(idx: number, refresh = false): void {
    const m = this.me().team[idx];
    if (!m) { this.closePop(); return; }
    const key = `s${idx}`;
    if (!refresh && this.popKey === key && !this.pop.hidden) { this.closePop(); return; }
    this.popKey = key;
    const sk = CHARACTERS[m.id].skill;
    const reason = this.skillReason(idx);
    const use = el('button', { type: 'button', class: 'btn primary' }, '기술 쓰기');
    use.addEventListener('click', () => this.sendAct({ t: 'act', a: { t: 'skill', idx } }));
    const body = el('div', { class: 'pop-body' }, portrait(m.id, 40, '', this.seat),
      el('div', {}, el('b', {}, `${CHARACTERS[m.id].name} · ${sk.name} (${sk.cost}%)`), el('p', {}, `${sk.when === 'battle' ? '전투 때 무작위' : '내 차례에 굴리기 전'} · ${sk.desc}`)));
    this.pop.replaceChildren(body, reason ? el('div', { class: 'pop-why' }, reason) : use);
    this.pop.hidden = false;
    this.markSel();
  }

  private markSel(): void {
    for (const [i, c] of [...this.hand.children].entries()) c.classList.toggle('sel', this.popKey === `c${i}`);
    for (const [i, c] of [...this.skills.querySelectorAll('.skill-btn')].entries()) c.classList.toggle('sel', this.popKey === `s${i}`);
  }

  private closePop(): void {
    this.pop.hidden = true;
    this.popKey = null;
    this.markSel();
  }

  // ── 연출 ──────────────────────────────────────────
  private async pump(): Promise<void> {
    if (this.playing || !this.scene) return;
    this.playing = true;
    this.renderControls();
    while (this.queue.length && !this.destroyed) {
      const job = this.queue.shift()!;
      if (job.t === 'result') { await this.showResult(job.msg); continue; }
      if (job.t === 'watchEnd') { await this.showWatchEnd(job.ranking); continue; }
      if (job.t === 'first') { await this.playFirstDie(job.roll); continue; }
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
        if (e.e === 'turn' || e.e === 'clash' || e.e === 'battle' || e.e === 'end') this.refreshWait();
      }
      this.view = structuredClone(job.state);
      this.final = job.state;
      this.deadline = job.deadline;
      // 전투가 끝났는데 무대가 남아 있으면(연출을 건너뛴 경우) 닫는다
      if (job.state.phase !== 'battle') this.closeStage();
      this.scene.sync(job.state);
      this.renderPlayers();
    }
    this.playing = false;
    if (this.destroyed) return;
    this.renderControls();
    this.idleHook?.();
  }

  private name(seat: number): string { return this.seats[seat]?.name ?? '?'; }

  /** 이야기 판: 싸움에 이긴 몬스터를 칸 가운데로 돌려보낸다(내 말이 밀려난 뒤나 다음 차례에) */
  private monHome(): void {
    if (this.monBack === null) return;
    this.scene?.monHome(this.monBack);
    this.monBack = null;
  }

  /** AI 끼리 싸우는 전투: 전투 무대 없이 판 위에 결과만 짧게(서버도 그만큼만 기다린다 — protocol.ts quickBattle) */
  private quick(a: number, b: number): boolean {
    const bots: boolean[] = [];
    for (const s of this.seats) bots[s.seat] = s.bot;
    return quickBattle(bots, a, b);
  }

  /** 자리 정보 한 줄: 골이 있는 판은 남은 칸, 둥근 판(1:1 대결)은 차지한 깃발 */
  private placeInfo(p: PlayerView, ring: boolean | undefined, v: GameView = this.view): string {
    if (p.finished) return '골인!';
    if (ring) return `깃발 ${flagCount(v, p.side)}/${v.flags.length}${p.out ? ' · 탈락' : ''}`;
    return p.out ? '탈락' : `남은 ${BOARDS[v.board].dist[p.tile]}칸`;
  }

  /** 전투 무대에 세울 두 팀(지금 보고 있는 상태 기준) */
  private stageInfo(a: number, b: number, forced: boolean, pushed = false): StageInfo {
    const f = (seat: number) => {
      const p = this.view.players[seat];
      return { seat, tint: this.tint[seat], name: this.name(seat), team: p.team.map((m) => m.id), hp: p.hp, maxHp: p.maxHp, look: this.seats[seat]?.look };
    };
    return { a: f(a), b: f(b), forced, pushed, mySeat: this.seat, board: this.final.board };
  }

  private setStageOpen(on: boolean): void {
    this.fieldWrap.classList.toggle('battling', on);
  }

  private closeStage(): void {
    const st = this.stageOf();
    if (st?.isOpen) st.close();
    this.setStageOpen(false);
  }

  private log(text: string): void {
    this.logEl.textContent = text;
    this.logEl.classList.remove('show');
    void this.logEl.offsetWidth;
    this.logEl.classList.add('show');
  }

  /** 판 가운데 큰 알림. word: 붐힐 글자 그림(word_start 등)을 글 위에 함께 띄운다(그림 조각이 있을 때) */
  private banner(text: string, ms = 1100, word = ''): void {
    const pic = word ? uiPic(word) : '';
    if (pic) this.bannerEl.replaceChildren(el('img', { class: 'm-banner-word', src: pic, alt: '' }), el('span', {}, text));
    else this.bannerEl.textContent = text;
    this.bannerEl.classList.remove('show');
    void this.bannerEl.offsetWidth;
    this.bannerEl.classList.add('show');
    this.bannerEl.style.animationDuration = `${ms}ms`;
  }

  /**
   * 나에게 일어난 중요한 일을 판 위쪽에 크게 알린다(위쪽 한 줄 알림은 놓치기 쉽다).
   * 기다리지 않는다: 다음 연출과 함께 1.8초 동안 보였다 사라진다. 관전 중에는 띄우지 않는다
   */
  private alertMe(seat: number, title: string, sub: string, tone: 'good' | 'bad'): void {
    if (this.watching || seat !== this.seat) return;
    this.alertEl.className = `m-alert ${tone}`;
    this.alertEl.replaceChildren(el('b', {}, title), sub ? el('span', {}, sub) : '');
    void this.alertEl.offsetWidth;
    this.alertEl.classList.add('show');
    navigator.vibrate?.(tone === 'bad' ? [40, 60, 40] : 30);
  }

  private async play(e: GameEvent, speed: number): Promise<void> {
    const sc = this.scene!;
    const ms = (n: number) => n / speed;
    switch (e.e) {
      case 'turn':
        this.monHome();
        sc.setTurn(e.seat);
        if (e.seat === this.seat) { this.banner('내 차례!'); sfx('turn'); navigator.vibrate?.(30); }
        break;
      case 'skip':
        this.alertMe(e.seat, '이번 턴은 쉽니다', e.left ? `물풍선에 갇혀 있다 · 남은 ${e.left}턴` : '물풍선에 갇혀 있다', 'bad');
        sc.floatSeat(e.seat, '갇혀서 쉰다…', '#cfe6ff');
        this.log(`${this.name(e.seat)}: 물풍선에 갇혀 이번 턴은 쉽니다`);
        await wait(ms(600));
        break;
      case 'roll':
        await showMoveDice(this.fx, e, this.name(e.seat), SEAT_CSS[this.tint[e.seat]], ms(950), this.popAt(e.seat), this.diceOf(e.seat));
        break;
      case 'move':
        await sc.move(e.seat, e.path, ms(180));
        break;
      case 'branch':
        this.log(`${this.name(e.seat)}: 갈림길!`);
        break;
      case 'meet':
        sc.floatSeat(e.foe, '길을 막았다!', '#ffd0a0');
        this.log(`${this.name(e.seat)} 앞에 ${this.name(e.foe)}! 덤빌까?`);
        break;
      case 'pass':
        sc.floatSeat(e.seat, '지나간다', '#ffffff');
        await wait(ms(300));
        break;
      case 'push':
        sc.floatSeat(e.seat, PUSH_TEXT[e.reason], '#ffd0a0');
        await sc.push(e.seat, e.path, ms(150));
        this.monHome();
        await wait(ms(300));
        break;
      case 'help': {
        // 민 말과 밀린 말이 같은 칸이라 글이 겹치지 않게 '+N칸'은 잠깐 뒤에 띄운다. 밀린 말의 이동·전투는 뒤따르는 이벤트로 그린다
        sc.floatSeat(e.seat, '밀어주기!', '#9dffcf');
        sfx('good');
        this.log(`${this.name(e.seat)}: 우리 편 ${this.name(e.ally)}에게 밀어주기! ${e.steps}칸 먼저 보내고, 나는 남은 ${e.left}칸을 그대로 간다`);
        this.alertMe(e.seat, '밀어주기!', `우리 편이 ${e.steps}칸 먼저 가요. 나는 남은 ${e.left}칸 그대로!`, 'good');
        this.alertMe(e.ally, '우리 편이 밀어 줬다!', `${this.name(e.seat)} 덕분에 ${e.steps}칸 앞으로. 길에서 만나는 상대와는 꼭 싸워요`, 'good');
        await wait(ms(450));
        sc.floatSeat(e.ally, `밀려서 +${e.steps}칸!`, '#9dffcf');
        await wait(ms(350));
        break;
      }
      case 'jump':
        if (e.reason === 'warp') this.log(`${this.name(e.seat)}: 비밀 통로로 순간이동!`);
        await sc.jump(e.seat, e.to, ms(880));
        break;
      case 'boost':
        sc.floatSeat(e.seat, `물살! +${e.steps}칸`, '#7ff0ff');
        sfx('boost');
        await wait(ms(300));
        break;
      case 'tile':
        await this.playTile(e, ms);
        break;
      case 'joker':
        sc.floatTile(e.tile, `깜짝! → ${TILE_NAMES[e.as]}`, '#9dffcf');
        sfx('star');
        this.log(`${this.name(e.seat)}: 깜짝 칸이 ${TILE_NAMES[e.as]}(으)로 변했다`);
        await wait(ms(700));
        break;
      case 'fate': {
        const good = e.result === 'lucky';
        await showJudge(this.fx, `${this.name(e.seat)} · 운명의 주사위`, e.dice, FATE_TEXT[e.result], good, ms(1280), this.popAt(e.seat), this.diceOf(e.seat));
        break;
      }
      case 'jail':
        if (e.needle) this.alertMe(e.seat, '바늘로 감옥 탈출!', '물풍선 감옥을 바로 빠져나왔다', 'good');
        else this.alertMe(e.seat, '물풍선 감옥!', `${e.turns}턴 갇힌다 · 같은 수가 나오면 탈출`, 'bad');
        this.log(e.needle ? `${this.name(e.seat)}: 감옥! 바늘로 바로 빠져나왔다` : `${this.name(e.seat)}: 물풍선 감옥에 ${e.turns}턴 갇혔다`);
        await sc.trap(e.seat, e.needle, ms(700), '감옥!');
        break;
      case 'escape':
        await showJudge(this.fx, `${this.name(e.seat)} · 탈출 주사위`, e.dice, e.ok ? '같은 수! 탈출!' : `실패… ${e.left ? `남은 ${e.left}턴` : '다음 턴에 풀려난다'}`, e.ok, ms(1280), this.popAt(e.seat), this.diceOf(e.seat));
        if (e.ok) sc.release(e.seat);
        break;
      case 'draw':
        sfx('card');
        if (e.full) sc.floatSeat(e.seat, '카드가 가득!', '#ffd84a');
        else sc.floatSeat(e.seat, e.item ? `+${ITEMS[e.item].name}` : '카드 +1', '#ffd84a');
        await wait(ms(400));
        break;
      case 'item':
        await this.playItem(e, ms);
        break;
      case 'skill': {
        const sk = CHARACTERS[e.char].skill;
        sc.floatSeat(e.seat, `${sk.name}!${e.heal ? ` +${e.heal}` : ''}`, '#ffe9a0');
        sfx('good');
        this.log(`${this.name(e.seat)}: ${CHARACTERS[e.char].name}의 기술 ${sk.name}`);
        await wait(ms(900));
        break;
      }
      case 'trap':
        if (e.needle) this.alertMe(e.seat, '바늘로 탈출!', `${this.name(e.owner)}의 물풍선을 터뜨렸다`, 'good');
        else this.alertMe(e.seat, '물풍선에 갇혔다!', `${this.name(e.owner)}의 함정 · ${e.turns}턴 쉰다`, 'bad');
        sc.removeTrap(e.tile);
        this.log(e.needle ? `${this.name(e.seat)}: 바늘로 물풍선을 터뜨리고 빠져나왔다` : `${this.name(e.seat)}: ${this.name(e.owner)}의 물풍선에 갇혀 ${e.turns}턴 쉰다`);
        await sc.trap(e.seat, e.needle, ms(700));
        break;
      case 'clash':
        this.clashPushed = !!e.pushed;
        this.log(`${this.name(e.a)} → ${this.name(e.b)} 결투!${e.forced ? ' (결투장)' : e.pushed ? ' (밀려 가다 만남)' : ''}`);
        if (this.quick(e.a, e.b)) {
          await sc.clash(e.a, e.b, e.tile, ms(QUICK_CLASH_MS - 50));
          break;
        }
        {
          const stage = this.stageOf();
          if (stage) {
            this.setStageOpen(true);
            await Promise.all([sc.clash(e.a, e.b, e.tile, ms(700)), stage.open(this.stageInfo(e.a, e.b, e.forced, e.pushed), ms(1350))]);
          } else {
            await Promise.all([sc.clash(e.a, e.b, e.tile, ms(700)), showClash(this.fx, e, this.seats, this.tint, ms(1350))]);
          }
        }
        break;
      case 'battle': {
        const stage = this.stageOf();
        if (this.quick(e.a.seat, e.b.seat)) {
          await showQuickBattle(this.fx, e, this.seats, this.tint, ms(QUICK_BATTLE_MS - 100));
        } else if (stage) {
          this.setStageOpen(true);
          const arena = BOARDS[this.view.board].tiles[e.tile]?.type === 'arena';
          await stage.fight(e, this.stageInfo(e.a.seat, e.b.seat, arena, this.clashPushed), ms(5900));
          this.setStageOpen(false);
        } else {
          await showBattle(this.fx, e, this.seats, this.tint, this.seat, ms(5900));
        }
        const loser = e.winner === 'a' ? e.b : e.a;
        if (loser.damage) sc.hurt(loser.seat);
        break;
      }
      case 'steal': {
        const what = e.items.every((x) => x) ? e.items.map((x) => ITEMS[x!].name).join(', ') : `${e.items.length}장`;
        this.alertMe(e.from, '카드를 빼앗겼다!', `${this.name(e.to)} → ${what}`, 'bad');
        sc.floatSeat(e.to, `약탈! (${what})`, '#ffd84a');
        sfx('card');
        this.log(`${this.name(e.to)} → ${this.name(e.from)}의 카드 ${what}을(를) 빼앗았다`);
        await wait(ms(400));
        break;
      }
      case 'out':
        // 이야기 판: 몬스터·물폭탄에 체력이 다 떨어짐(by = -1)
        this.banner(e.by < 0 ? '체력이 다 떨어졌다…' : `${this.name(e.seat)} 탈락!`, 1400);
        this.log(e.by < 0 ? `${this.name(e.seat)}: 체력이 다 떨어졌다` : `${this.name(e.by)}이(가) ${this.name(e.seat)}을(를) 탈락시켰다`);
        await sc.out(e.seat, ms(1250));
        break;
      case 'finish':
        sc.hurrah(e.seat);
        this.banner(`${this.name(e.seat)} 골인!`, 1600);
        await wait(ms(800));
        break;
      case 'flag': {
        const flag = `${ELEMENT_NAMES[e.el]} 깃발`;
        const mySide = this.view.players[e.seat].side;
        if (e.from === mySide) {
          sc.floatSeat(e.seat, e.heal ? `내 ${flag} · 체력 +${e.heal}` : `내 ${flag}`, '#7dff9a');
          if (e.heal) sfx('good');
          await wait(ms(450));
          break;
        }
        sc.setFlag(e.tile, mySide);
        sfx('star');
        sc.floatTile(e.tile, e.from === null ? `${flag} 차지!` : `${flag} 빼앗음!`, '#ffe14d');
        this.log(`${this.name(e.seat)}: ${flag}을(를) ${e.from === null ? '차지했다' : '빼앗았다'} (${flagCount(this.view, mySide) + (e.from === mySide ? 0 : 1)}/${this.view.flags.length})`);
        await wait(ms(800));
        break;
      }
      case 'mclash': {
        const mon = this.view.story?.mons.find((m) => m.id === e.mon);
        this.log(`${this.name(e.seat)} 앞에 ${monName(mon?.kind ?? '', mon?.form)}! 싸우자!`);
        await sc.monClash(e.seat, e.mon, ms(650));
        break;
      }
      case 'mfight': {
        const mon = this.view.story?.mons.find((m) => m.id === e.mon);
        const max = mon?.maxHp ?? 0;
        const mName = monName(e.kind, e.form);
        // 두 번째 모습이 남은 보스의 체력이 바닥나면 쓰러지지 않고 곧 변신한다(다음 이벤트 mform)
        const change = !!(e.boss && e.winner === 'me' && e.foe.hpAfter <= 0 && mon?.next);
        await showMonFight(this.fx, e, this.seats, this.tint[e.seat] ?? 0, ms(e.boss ? 3350 : 2350), change);
        const win = e.winner === 'me';
        sc.monResult(e.seat, e.mon, win, e.boss ? { hp: e.foe.hpAfter, max } : undefined);
        if (!win) {
          const me = e.me;
          this.alertMe(e.seat, `${mName}에게 졌다!`, me.blocked ? '피해를 막았다' : `체력 -${me.damage}${me.push ? ` · ${me.push}칸 밀림` : ''}`, 'bad');
          this.log(`${this.name(e.seat)}: ${mName}에게 졌다${me.damage ? ` (체력 -${me.damage})` : ''}`);
        } else if (e.boss && e.foe.hpAfter > 0) {
          this.log(`${mName}에게 ${e.foe.damage} 피해! 남은 체력 ${e.foe.hpAfter}`);
        }
        if (!win || (e.boss && e.foe.hpAfter > 0)) this.monBack = e.mon;
        await wait(ms(200));
        break;
      }
      case 'mform': {
        // 보스 두 번째 모습: 체력이 바닥나면 변신해 다시 일어선다(대왕골렘: 나무 몸 → 돌 몸)
        const name = monName(e.kind, e.form);
        this.banner(`${monName(e.kind)}이(가) 변신했다!`, 1800);
        this.log(`${monName(e.kind)}이(가) ${name}(으)로 변신했다! 체력 ${e.hp} · 주사위 ${e.dice}개`);
        await sc.monChange(e.mon, e.hp, e.hp, ms(2500));
        this.monBack = e.mon;
        break;
      }
      case 'mdown': {
        const downForm = this.view.story?.mons.find((m) => m.id === e.mon)?.form;
        const gift = e.drop === 'gauge' ? `기술 +${e.gauge ?? 0}%` : e.drop === 'heal' ? `체력 +${e.heal ?? 0}` : e.drop === 'card' ? '카드 +1' : '';
        if (e.boss) {
          this.banner(`${monName(e.kind, downForm)}을(를) 쓰러뜨렸다!`, 1800);
          this.log(`${monName(e.kind, downForm)}을(를) 쓰러뜨렸다! 골인!`);
          await sc.monDown(e.mon, ms(1500));
        } else {
          sc.floatTile(e.tile, gift ? `무찔렀다! ${gift}` : '무찔렀다!', '#ffe14d');
          this.log(`${this.name(e.seat)}: ${monName(e.kind)}을(를) 무찔렀다${gift ? ` · ${gift}` : ''}`);
          await sc.monDown(e.mon, ms(650));
        }
        break;
      }
      case 'bomb':
        sc.setBomb(e.tile);
        if (e.tile !== null) this.log('물폭탄이 놓였다! 내 차례가 끝나면 빨간 칸이 터진다');
        await wait(ms(350));
        break;
      case 'boom':
        await sc.boom(e.tile, e.seat !== null, ms(e.seat !== null ? 1050 : 600));
        if (e.seat !== null) {
          sc.hurt(e.seat);
          sc.floatSeat(e.seat, `물폭탄! -${e.damage}`, '#ff8a8a');
          this.alertMe(e.seat, '물폭탄에 맞았다!', `체력 -${e.damage}`, 'bad');
          this.log(`${this.name(e.seat)}: 물폭탄에 맞았다 (체력 -${e.damage})`);
        } else sc.floatTile(e.tile, '펑!', '#9fd8ff');
        break;
      case 'lap':
        sc.floatSeat(e.seat, '한 바퀴! 카드 +1', '#ffe9a0');
        this.log(`${this.name(e.seat)}: 한 바퀴를 돌았다`);
        await wait(ms(400));
        break;
      case 'end':
        this.ended = true;
        if (e.story) this.banner(storyEndText(e.story), 1800);
        else if (e.reason === 'flags') { sc.hurrah(e.winner); this.banner(`${this.name(e.winner)} 승리! (깃발 4개)`, 1800); }
        else if (e.reason === 'rounds') this.banner(`${roundsOf(this.view)}라운드 끝!${BOARDS[this.view.board].ring ? ' 깃발이 많은 쪽이 승리' : ''}`, 1600);
        else if (this.team) this.banner(`${SIDE_NAMES[e.side]} 승리!${e.reason === 'ko' ? ' (모두 탈락시켰다)' : ''}`, 1600);
        else if (e.reason === 'ko') this.banner(`${this.name(e.winner)} 승리! (탈락시키기)`, 1600);
        await wait(ms(800));
        break;
      default:
        break;
    }
  }

  private async playTile(e: Extract<GameEvent, { e: 'tile' }>, ms: (n: number) => number): Promise<void> {
    const sc = this.scene!;
    const who = this.name(e.seat);
    switch (e.kind) {
      case 'item': sc.floatSeat(e.seat, '선물 상자!', '#ffd84a'); break;
      case 'bless': this.alertMe(e.seat, '요정의 축복!', '카드를 가득 채웠다', 'good'); sfx('good'); sc.floatSeat(e.seat, '요정의 축복!', '#ffb3e6'); this.log(`${who}: 카드를 가득 채웠다`); break;
      case 'curse': if (e.lost) this.alertMe(e.seat, '심술 칸!', `카드 ${e.lost}장을 모두 잃었다`, 'bad'); sfx('bad'); sc.floatSeat(e.seat, e.lost ? `카드 ${e.lost}장 잃음!` : '심술 칸(잃을 카드 없음)', '#c9a0ff'); this.log(`${who}: 심술 칸! 카드를 모두 잃었다`); break;
      case 'gauge': sfx('star'); sc.floatSeat(e.seat, `기술 +${e.gauge ?? 0}%`, '#ffe14d'); break;
      case 'lucky': sfx('good'); sc.floatSeat(e.seat, '행운! 다음 주사위 4~6', '#ffe14d'); break;
      case 'unlucky': this.alertMe(e.seat, '먹구름…', '다음 주사위는 1~3만 나온다', 'bad'); sfx('bad'); sc.floatSeat(e.seat, '먹구름… 다음 주사위 1~3', '#c8d0e0'); break;
      case 'weather':
        if (e.weather) {
          sc.setWeather(e.weather);
          this.banner(`날씨가 바뀌었다: ${weatherText(e.weather)}`, 1500);
          this.log(`${ELEMENT_NAMES[e.weather]} 속성 캐릭터가 싸울 때 유리해졌다`);
        }
        break;
      case 'arena': sc.floatSeat(e.seat, '결투장을 지킨다!', '#ff9a9a'); break;
      case 'boost': sc.floatSeat(e.seat, '물살은 한 턴에 한 번', '#cfe6ff'); break;
      default: break;
    }
    await wait(ms(450));
  }

  private async playItem(e: Extract<GameEvent, { e: 'item' }>, ms: (n: number) => number): Promise<void> {
    const sc = this.scene!;
    const who = this.name(e.seat);
    const name = ITEMS[e.item].name;
    sfx('use');
    switch (e.item) {
      case 'shoe':
        sc.floatSeat(e.seat, '신발! 주사위 +1개', '#7ff0ff');
        break;
      case 'turtle':
        this.alertMe(e.target!, '거북 카드에 걸렸다!', `${who} · 다음 주사위는 1~3만 나온다`, 'bad');
        sc.floatSeat(e.target!, '거북… 다음 주사위 1~3', '#9dffcf');
        this.log(`${who}: 거북 → ${this.name(e.target!)}`);
        break;
      case 'ginseng':
        sc.floatSeat(e.seat, `산삼! +${e.heal ?? 0}`, '#7dff9a');
        break;
      case 'owl':
        sc.floatSeat(e.seat, '부엉이! 전투 없음', '#ffe9a0');
        break;
      case 'balloon':
        if (e.tile !== undefined) sc.placeTrap(e.tile, e.seat);
        sc.floatSeat(e.seat, '물풍선 설치!', '#9fd8ff');
        this.log(`${who}: 물풍선 함정을 놓았다`);
        break;
      case 'banana':
        this.alertMe(e.target!, '바나나에 미끄러졌다!', `${who}의 바나나 · 뒤로 밀린다`, 'bad');
        this.log(`${who}: 바나나 → ${this.name(e.target!)}`);
        sc.floatSeat(e.seat, '바나나!', '#ffe14d');
        break;
      default:
        sc.floatSeat(e.seat, name, '#ffffff');
        break;
    }
    await wait(ms(700));
  }

  /** 깃발 주인 이름: 1:1 대결은 그 자리 사람, 편이 있으면 편 이름 */
  private sideOwner(side: number): string {
    if (this.team) return SIDE_NAMES[side] ?? '';
    const p = this.final.players.find((x) => x.side === side);
    return p ? this.name(p.seat) : '';
  }

  // ── 보드 칸 누르기 ─────────────────────────────────
  private onTileTap(id: number): void {
    const f = this.final;
    if (this.canAct() && f.phase === 'branch' && f.pending) {
      const i = f.pending.options.indexOf(id);
      if (i >= 0) { this.sendAct({ t: 'act', a: { t: 'branch', choice: i } }); return; }
    }
    const t = BOARDS[f.board].tiles[id];
    const extra = t.type === 'warp' ? ` ${t.label}` : t.type === 'weather' && t.el ? `(${weatherText(t.el)})` : t.type === 'boost' ? ` +${t.n}` : t.type === 'flag' && t.el ? `(${ELEMENT_NAMES[t.el]})` : '';
    const here = f.players.filter((p) => p.tile === id && !p.out).map((p) => p.name);
    const trap = f.traps.find((tr) => tr.tile === id);
    const flag = t.type === 'flag' ? (f.flags ?? []).find((x) => x.tile === id) : undefined;
    const owner = flag ? ` · ${flag.side === null ? '아직 주인 없음' : `${this.sideOwner(flag.side)}의 깃발`}` : '';
    toast(`${TILE_NAMES[t.type]}${extra}${owner}: ${TILE_HELP[t.type]}${trap ? ` · ${this.name(trap.owner)}의 물풍선 함정` : ''}${here.length ? ` · 여기: ${here.join(', ')}` : ''}`, 3400);
  }

  // ── 팝업 ──────────────────────────────────────────
  private showTeam(seat: number): void {
    const s = this.seats[seat];
    const p = this.final.players[seat];
    const list = el('div', { class: 'team-info' });
    for (const [i, m] of s.team.entries()) {
      const def = CHARACTERS[m.id];
      const st = charStats(m.id, m.level);
      const role = i === 0 ? `공격 주사위 ${st.atk}개 · 공격력 ${st.power}` : i === 1 ? `방어 주사위 ${st.def}개` : `작전 +${st.wit}`;
      list.append(el('div', { class: 'ti-row' }, portrait(m.id, 36, '', this.tint[seat]),
        el('div', { class: 'ti-text' }, el('b', {}, `${POSITIONS[i]} · ${def.name} Lv.${m.level} (${ELEMENT_NAMES[def.el]})`),
          el('span', { class: 'ti-role' }, role),
          el('small', {}, `기술 ${def.skill.name}(${def.skill.cost}%): ${def.skill.desc}`))));
    }
    const bonds = p.bonds ?? [];
    if (bonds.length) list.append(el('div', { class: 'bond-list' }, ...bonds.map((b) => bondChip(b))));
    list.append(el('p', { class: 'ti-lead' }, `팀 체력 ${p.hp}/${p.maxHp} · 기술 게이지 ${p.gauge}% · 카드 ${p.hand.length}장 · 덱 남은 ${p.pile}장 · 전투 ${p.stats.battles}번(승 ${p.stats.wins}) · 탈락시킴 ${p.stats.kos}`));
    const title = this.team ? `${s.name} · ${SIDE_NAMES[p.side]}${p.side === this.tint[this.seat] ? '(우리 편)' : ''}` : s.name;
    const actions: ModalAction[] = [{ label: '닫기', back: true }];
    // 다른 사람(봇이 아닌)의 칸: 신고(관전 중에도)
    if (!this.local && s.uid && s.uid !== this.host.myUid()) actions.push({ label: '신고', onClick: () => this.report({ uid: s.uid!, name: s.name }, 'play') });
    showModal(title, list, actions, { dismissable: true });
  }

  /** 판에서 신고 창 열기 */
  private report(who: { uid: string; name: string }, hint: ReportReason): void {
    openReport(who, (m) => this.host.send(m), { hint, onBlock: () => { this.refreshBoxes(); toast(`${who.name}님을 차단했습니다`); } });
  }

  /** 프로필이 바뀌었을 때(채팅 막힘) */
  syncMute(): void { this.matchBox?.syncMute(); this.sideBox?.syncMute(); this.host.chats.syncMute(); }

  private openEmotes(): void {
    const box = el('div', { class: 'emote-grid' });
    const close = showModal('이모트', box, [], { dismissable: true });
    for (const id of EMOTES) {
      const b = el('button', { type: 'button', class: 'emote-btn' }, icon(`emote_${id}`, '', 40), el('span', {}, EMOTE_TEXT[id]));
      b.addEventListener('click', () => { close(); this.host.send({ t: 'emote', id }); });
      box.append(b);
    }
  }

  /** 안드로이드 뒤로가기: 전체 지도면 가까이 보기로, 아니면 나가기 확인 */
  back(): void {
    if (this.chatPanel && !this.chatPanel.hidden) { this.toggleChat(false); return; }
    if (this.scene?.isOverview && this.mapBtn) { this.mapBtn.click(); return; }
    this.confirmLeave();
  }

  private confirmLeave(): void {
    if (this.ended) { this.host.endMatch(); return; }
    if (this.watching) { this.host.send({ t: 'unwatch' }); this.host.endMatch(); return; }
    if (this.tutorial) {
      showModal('튜토리얼을 그만할까요?', `${this.host.tutorialNote?.() ?? ''}오른쪽 위 정보 버튼에서 언제든 다시 할 수 있어요.`, [
        { label: '계속하기', primary: true, back: true },
        { label: '그만하기', danger: true, onClick: () => { if (!this.host.send({ t: 'leave' })) this.host.endMatch(); } },
      ]);
      return;
    }
    if (this.final.story) {
      showModal('이야기 판을 그만할까요?', '그만두면 이번 판은 보상 없이 끝나요. 언제든 다시 할 수 있어요.', [
        { label: '계속하기', primary: true, back: true },
        { label: '그만하기', danger: true, onClick: () => { if (!this.host.send({ t: 'leave' })) this.host.endMatch(); } },
      ]);
      return;
    }
    showModal('판에서 나갈까요?', '나가면 이번 판 보상을 받지 못하고, 남은 판은 AI가 대신 둡니다.', [
      { label: '계속하기', primary: true, back: true },
      { label: '나가기', danger: true, onClick: () => { if (!this.host.send({ t: 'leave' })) this.host.endMatch(); } },
    ]);
  }

  private async showResult(m: ResultMsg): Promise<void> {
    this.ended = true;
    this.renderControls();
    await wait(300);
    if (m.story) { await this.showStoryResult(m, m.story); return; }
    sfx(m.place === 1 ? 'goal' : 'lose');
    const f = this.final;
    const rows = this.resultRows(m.ranking);
    const st = f.players[this.seat].stats;
    const base = this.versus ? `${m.place === 1 ? '승리' : '패배'} ${m.place === 1 ? TEAM_COINS.win : TEAM_COINS.lose}` : `순위 ${PLACE_COINS[m.place - 1] ?? 0}`;
    const reward = this.local
      ? el('p', { class: 'reward' }, '오프라인 연습은 보상이 없습니다')
      : el('div', { class: 'reward' },
        el('div', { class: 'reward-coins' }, icon('coin', '₩', 22), el('b', {}, `+${m.coins}`)),
        el('small', {}, `${base} + 전투 승리 ${st.wins}×${WIN_COINS} + 탈락시킴 ${st.kos}×${KO_COINS}${this.practice ? ' → 연습은 절반' : ''}`));
    const body = el('div', {}, rows, reward);
    // 붐힐 결과 글자: 이기면(1등·이긴 편) WIN!!, 아니면 LOSE!!. 이기면 뒤에 반짝이는 별 그림
    const word = uiPic(m.place === 1 ? 'word_win' : 'word_lose');
    if (word) {
      body.prepend(el('div', { class: `result-word${m.place === 1 ? ' win' : ''}` },
        m.place === 1 ? el('img', { class: 'result-burst', src: uiPic('levelup'), alt: '' }) : '',
        el('img', { class: 'result-letters', src: word, alt: m.place === 1 ? '승리' : '패배' })));
    }
    if (m.delta !== undefined && !this.local) {
      // 랭크전: 점수 변화와 등급(바뀌었으면 알린다)
      const now = m.profile.rank.points;
      const before = tierOf(now - m.delta);
      const after = tierOf(now);
      const moved = before.id === after.id ? '' : after.min > before.min ? ` · ${after.name}로 올랐어요!` : ` · ${after.name}로 내려갔어요`;
      body.append(el('div', { class: `rank-delta${m.delta > 0 ? ' up' : m.delta < 0 ? ' down' : ''}` },
        tierPill(after), el('b', {}, `랭크 점수 ${signed(m.delta)}`), el('span', {}, `→ ${now}점${moved}`)));
    } else if (m.kind === 'room') {
      body.append(el('p', { class: 'muted rank-note' }, '친선전이라 랭크 점수는 그대로예요'));
    }
    const title = this.team
      ? (m.place === 1 ? `승리! ${SIDE_NAMES[f.players[this.seat].side]}` : '아쉽게 졌습니다')
      : this.versus ? (m.place === 1 ? '승리! 축하합니다' : '아쉽게 졌습니다')
        : (m.place === 1 ? '1등! 축하합니다' : `${PLACE_LABEL[m.place - 1] ?? ''}`);
    showModal(title, body,
      [{ label: '로비로', primary: true, back: true, onClick: () => this.host.endMatch() }], { cls: 'result' });
  }

  /** 이야기 판 결과: 깼으면 끝 대사 → 별·보상 창(다음 단계·다시 하기·로비로) */
  private async showStoryResult(m: ResultMsg, o: NonNullable<ResultMsg['story']>): Promise<void> {
    const st = stageOf(o.stage);
    if (!st) { this.host.endMatch(); return; }
    const clear = o.stars[0];
    sfx(clear ? 'goal' : 'lose');
    if (clear) { await wait(600); await playTalk(st.after); }
    const r = this.final.story?.result;
    const { title, body, next } = storyResult(o, r);
    const story = { profile: () => m.profile, send: (msg: ClientMsg) => this.host.send(msg) };
    const go = (id: string) => { this.host.endMatch(); openStage(story, id); };
    const actions: ModalAction[] = [{ label: '로비로', back: true, onClick: () => this.host.endMatch() }, { label: '다시 하기', onClick: () => go(st.id) }];
    if (next) actions.push({ label: '다음 단계', primary: true, onClick: () => go(next.id) });
    else actions[clear ? 0 : 1].primary = true;
    showModal(title, body, actions, { cls: 'result story-result-modal' });
  }

  /** 순위 줄들(팀전은 편마다 나눈다) */
  /** 1:1 대결이 어떻게 끝났는지 한 줄(깃발 4개·탈락·라운드 끝) */
  private duelNote(ranking: number[]): string {
    const f = this.final;
    if (!BOARDS[f.board].ring || ranking.length < 2) return '';
    const [w, l] = ranking.map((seat) => f.players[seat]);
    const fw = flagCount(f, w.side);
    const fl = flagCount(f, l.side);
    if (fw === (f.flags ?? []).length && fw > 0) return '속성 깃발 4개를 모두 차지해서 이겼어요';
    if (l.out || l.hp <= 0) return '상대 체력을 0으로 만들어 이겼어요';
    if (fw !== fl) return `${roundsOf(f)}라운드가 끝나고 깃발이 더 많은 쪽이 이겼어요(${fw} 대 ${fl})`;
    return `${roundsOf(f)}라운드가 끝났고 깃발 수가 같아(${fw} 대 ${fl}) 체력이 더 남은 쪽이 이겼어요`;
  }

  private resultRows(ranking: number[]): HTMLElement {
    const f = this.final;
    const b = BOARDS[f.board];
    const rows = el('div', { class: 'result-list' });
    const winSide = f.players[ranking[0]]?.side;
    ranking.forEach((seat, i) => {
      const p = f.players[seat];
      const s = this.seats[seat];
      const tint = this.tint[seat];
      // 팀전은 편마다 줄을 나눈다(순위는 이긴 편이 먼저)
      if (this.team && (i === 0 || f.players[ranking[i - 1]].side !== p.side)) {
        rows.append(el('div', { class: 'rr-side', style: `--c:${SEAT_CSS[tint]}` }, `${SIDE_NAMES[p.side]} · ${p.side === winSide ? '승리' : '패배'}`));
      }
      rows.append(el('div', { class: `rr${seat === this.seat ? ' me' : ''}`, style: `--c:${SEAT_CSS[tint]}` },
        el('b', { class: 'rr-place' }, this.team ? '' : this.versus ? (i === 0 ? '승리' : '패배') : PLACE_LABEL[i]), portrait(s.team[0].id, 32, '', tint),
        el('div', { class: 'rr-name' }, s.name), el('div', { class: 'rr-info' }, this.placeInfo(p, b.ring, f))));
    });
    const note = this.duelNote(ranking);
    if (note) rows.append(el('p', { class: 'muted duel-note' }, note));
    return rows;
  }

  /** 관전하던 판이 끝남: 순위만(보상 없음) */
  private async showWatchEnd(ranking: number[]): Promise<void> {
    this.ended = true;
    this.renderControls();
    await wait(300);
    sfx('goal');
    const f = this.final;
    const first = ranking[0];
    const title = this.team ? `${SIDE_NAMES[f.players[first]?.side ?? 0]} 승리!` : this.versus ? `${this.name(first)} 승리!` : `${this.name(first)} 1등!`;
    const body = el('div', {}, this.resultRows(ranking), el('p', { class: 'muted rank-note' }, '관전한 판이 끝났어요'));
    showModal(title, body, [{ label: '로비로', primary: true, back: true, onClick: () => this.host.endMatch() }], { cls: 'result' });
  }

  /** 판이 열릴 때: 판 이름과 판 방식(팀전이면 내 편) */
  private introBanner(): void {
    const f = this.final;
    if (this.watching) {
      setTimeout(() => { if (!this.destroyed) this.banner(`관전 · ${BOARDS[f.board].name} · ${MODES[f.mode].name}`, 2000); }, 400);
      return;
    }
    // 아무도 움직이지 않은 첫 차례에만(골이 있는 판은 자리마다 조금 앞에서 출발한다: headStart)
    const ring = !!BOARDS[f.board].ring;
    if (f.round > 1 || f.turn !== (f.first ?? 0) || f.players.some((p) => p.trail.length !== headStart(f, p.seat) + 1 || (ring && p.tile !== startOf(f, p.seat)))) return;
    // 팀전: 판 이름을 띄운 뒤 선공 주사위를 굴린다. 보드를 다 불러온 뒤 첫 이벤트보다 먼저 보이게 연출 줄 맨 앞에 넣는다
    if (f.firstRoll) { this.queue.unshift({ t: 'first', roll: f.firstRoll }); return; }
    setTimeout(() => { if (!this.destroyed) this.banner(this.introText(), 2000, 'word_start'); }, 400);
  }

  private introText(): string {
    const f = this.final;
    const st = f.story ? stageOf(f.story.stage) : undefined;
    if (st) return `${st.id} ${st.name} · ${st.goal}`;
    const side = this.team ? ` · 나는 ${SIDE_NAMES[f.players[this.seat].side]}` : '';
    return `${BOARDS[f.board].name} · ${MODES[f.mode].name}${side}`;
  }

  /** 팀전 시작: 판 이름 → 선공 주사위(빨강·파랑 면). 서버는 그만큼 기다린 뒤 첫 행동을 받는다(protocol.ts FIRST_ROLL_MS) */
  private async playFirstDie(roll: { face: number; side: number }): Promise<void> {
    this.banner(this.introText(), FIRST_BANNER_MS + 200, 'word_start');
    await wait(FIRST_BANNER_MS);
    this.log(`선공 주사위: ${roll.face} → ${SIDE_NAMES[roll.side]} 먼저 굴린다`);
    await showFirstDie(this.fx, roll, this.watching ? null : this.final.players[this.seat].side, FIRST_DIE_MS);
  }
}
