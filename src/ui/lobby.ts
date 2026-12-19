/**
 * 로비 아래 탭 5개: 홈(마당·랭크전·친선전 방·연습, 스크롤 없는 한 화면) / 캐릭터(팀·레벨업·덱·꾸미기) / 뽑기(확률 공개) /
 * 랭킹(시즌 등급·순위·전적) / 친구(위쪽에서 광장(접속자·지금 하는 판)·친구(신청·목록·같이 하기)·길드(guild-ui.ts)를 오감).
 * 채팅은 칸 4개(chat-hub.ts 전체·팀·친구·길드)로 광장·방·길드 화면에 붙는다.
 * 정보(게임 안내·소리·계정·필수 표기)는 머리줄 오른쪽 사람 버튼.
 * 프로필은 서버가 바꾸고(요청만 보낸다), 받은 프로필로 다시 그린다.
 */
import {
  BUILD_ID, CONTENT_ID_LABEL, COPYRIGHT_TEXT, SOURCE_NOTICE_EN, SOURCE_NOTICE_KO, privacyUrl, serverUrl,
} from '../config.ts';
import type { NetStatus } from '../net/connection.ts';
import { bondFx, bondsOf } from '../shared/bonds.ts';
import {
  BOARDS, CHARACTERS, CHAR_IDS, ELEMENT_NAMES, HAND_MAX, ITEMS, ITEM_IDS, MAX_LEVEL, MODES, MODE_IDS, POSITIONS, SIDE_NAMES, TILE_NAMES, boardFits, boardsFor,
  charStats, isBoardId, isModeId, levelGain, type CharId, type ModeId, type TileType,
} from '../shared/data.ts';
import {
  DUPLICATE_SHARDS, KO_COINS, PLACE_COINS, RARITY_NAMES, RARITY_RATES, RECENT_MAX, SUMMON_COST, TEAM_COINS, WIN_COINS, levelShards, shardsToMax, rollSeason, summonRates, validName,
  type MatchRecord, type Profile, type Summoned,
} from '../shared/progression.ts';
import { KIND_NAMES, RANK_PLACE, RANK_START, RANK_TEAM, TIERS, seasonEnd, seasonName, seasonOf, tierOf } from '../shared/ranking.ts';
import { TUTORIAL_COINS } from '../shared/tutorial.ts';
import { hasBadWord } from '../shared/chat.ts';
import { FRIEND_MAX, formatFriendCode, normalizeFriendCode } from '../shared/friends.ts';
import {
  QUEUE_SECONDS, RANKING_MAX, type BoardPick, type ChatLine, type ClientMsg, type Friend, type GuildInfo, type GuildMember, type GuildRow, type LiveMatch, type OnlineUser, type PurchaseLog, type RankRow, type RoomMember, type ServerMsg, type UserState,
} from '../shared/protocol.ts';
import { STORAGE_KEYS } from '../config.ts';
import { localSaveStorage as storage } from '../platform/storage.ts';
import { sfx } from '../audio/sound.ts';
import { block, blockedList, isBlocked, unblock } from './blocks.ts';
import { ChatBox } from './chat-box.ts';
import { ChatHub, type HubTab, type SharedChats } from './chat-hub.ts';
import { GuildPage } from './guild-ui.ts';
import { MiniChat } from './mini-chat.ts';
import { DailyUi, sideButton } from './daily-ui.ts';
import { DeckEditor, deckMix } from './deck-ui.ts';
import { DecoEditor } from './deco-ui.ts';
import { DexBook, charBondList, teamBonds } from './dex-ui.ts';
import { TopUp, walletHead } from './wallet-ui.ts';
import { el } from './dom.ts';
import { googleButton } from './google-mark.ts';
import { giftCodeForm } from './gift-ui.ts';
import { openStoryMap } from './story-ui.ts';
import { showModal, toast } from './modal.ts';
import fontLicense from './licenses/font-license.txt?raw';
import { openReport } from './report-ui.ts';
import { soundToggles } from './sound-ui.ts';
import { LobbyYard } from './lobby-yard.ts';
import { cardIcon, hasArt, icon, plateName, portrait, uiIcon, uiPic } from './pics.ts';
import { standingChar } from './canvas-art.ts';
import { SummonStage, playSummonFx } from './summon-fx.ts';
import { sparkIcon, sparkShopBody } from './spark-shop.ts';
import { onWideChange, toRight, twoPane } from './panes.ts';
import { STATE_LABEL, cardHead, helpButton, paras } from './card-bits.ts';
import { SPARK_SHARD, SPARK_SUMMON } from '../shared/sparks.ts';
import { leadOf } from '../shared/deco.ts';
import { ELEMENT_COLOR, HOW_TO_PLAY, TILE_HELP, TILE_LOOK, hex, isPadType, padName } from './texts.ts';
import { signed, tierPill } from './tier.ts';

export interface LobbyState {
  profile: Profile | null;
  net: NetStatus;
  queue: { mode: ModeId; waiting: number; need: number; seconds: number; at: number } | null;
  room: { code: string; host: boolean; mode: ModeId; board: BoardPick; members: RoomMember[]; me: number } | null;
  /** Google 로그인. available: 이 앱에서 쓸 수 있음 / linked: 이 계정이 연결됨 / busy: 로그인하는 중 */
  google: { available: boolean; linked: boolean; busy: boolean };
  /** 내 공개 번호(서버 welcome). 채팅에서 내 글을 알아보는 데 쓴다 */
  uid: string;
  /** 친구 목록과 내 친구 코드(서버 friends) */
  friends: Friend[];
  friendCode: string;
  /** 내 길드(서버 guild)와 들어갈 길드 목록(서버 guildList, 아직 안 받았으면 null) */
  guild: GuildInfo | null;
  guilds: GuildRow[] | null;
  /**
   * 다이아 충전. server: 서버가 충전을 받는다(welcome.pay) / support: 이 앱에서 쓸 수 있나(ok, web 브라우저, old 플러그인이 없는 옛 앱) /
   * prices: Google Play 가 알려 준 상품 가격 / history: 충전 기록(창을 열 때 받는다) / busy: 결제 창이 열려 있다
   */
  pay: { server: boolean; support: 'ok' | 'web' | 'old'; prices: Record<string, string>; history: PurchaseLog[] | null; busy: boolean };
}

export interface LobbyHost {
  readonly state: LobbyState;
  /** 친구(귓속말)·길드 채팅 창(판 화면과 같이 쓴다) */
  readonly chats: SharedChats;
  send(msg: ClientMsg): boolean;
  practice(mode: ModeId, board: BoardPick): void;
  /** 튜토리얼(따라 하기 판) */
  tutorial(): void;
  reconnect(): void;
  googleSignIn(): void;
  /** 다이아 충전(상품 id) */
  buyGems(id: string): void;
}

/** 마지막으로 고른 판 방식·판(기기에만 저장) */
function loadPrefs(): { mode: ModeId; board: BoardPick } {
  try {
    const raw = JSON.parse(storage.load(STORAGE_KEYS.playPrefs) ?? '{}') as { mode?: unknown; board?: unknown };
    return {
      mode: isModeId(raw.mode) ? raw.mode : 'solo',
      board: raw.board === 'random' || isBoardId(raw.board) ? raw.board : 'random',
    };
  } catch {
    return { mode: 'solo', board: 'random' };
  }
}

const boardName = (b: BoardPick) => (b === 'random' ? '무작위' : BOARDS[b].name);
const boardDesc = (mode: ModeId, b: BoardPick) => (b === 'random' ? `${boardsFor(mode).length}개 판 가운데 하나를 무작위로 고릅니다` : BOARDS[b].desc);
/** 판 방식에서 고를 수 있는 판들(하나뿐이면 무작위 없이 그 판만) */
const boardChoices = (mode: ModeId): BoardPick[] => { const list = boardsFor(mode); return list.length > 1 ? ['random', ...list] : list; };
/** 고른 판을 이 판 방식에 맞게: 맞지 않으면 무작위, 판이 하나뿐이면 그 판(1:1 대결은 경기장뿐) */
const boardIn = (mode: ModeId, b: BoardPick): BoardPick => {
  if (b !== 'random' && boardFits(mode, b)) return b;
  const list = boardsFor(mode);
  return list.length === 1 ? list[0] : 'random';
};

type Tab = 'play' | 'plaza' | 'friends' | 'guild' | 'rank' | 'chars' | 'summon' | 'info';
type Social = 'plaza' | 'friends' | 'guild';
const isSocial = (t: Tab): t is Social => t === 'plaza' || t === 'friends' || t === 'guild';
/** 아래 탭 5개. '친구'는 광장·친구 두 화면을 위쪽 버튼으로 오간다. 정보는 머리줄 오른쪽 버튼 */
type Nav = 'play' | 'chars' | 'summon' | 'rank' | 'social';
const NAV: [Nav, string][] = [['play', '홈'], ['chars', '캐릭터'], ['summon', '뽑기'], ['rank', '랭킹'], ['social', '친구']];
const navOf = (t: Tab): Nav | null => (isSocial(t) ? 'social' : t === 'info' ? null : t);
const navIcon = (n: Nav): HTMLElement => (n === 'play' ? icon('die', '홈', 30) : n === 'chars' ? portrait('bazzi', 30)
  : n === 'summon' ? icon('tile_item', '뽑', 30) : n === 'rank' ? uiIcon('crown', '랭') : icon('emote_hi', '친', 30));

/** 랭킹 탭을 열 때 이만큼 지났으면 서버에 다시 묻는다(ms) */
const RANKING_ASK_MS = 10_000;
/** 친구 목록 순서: 로비 → 방 → 대전 찾는 중 → 대전 중 → 관전 중 → 접속 안 함 */
const STATE_ORDER: Record<UserState | 'off', number> = { lobby: 0, room: 1, queue: 2, match: 3, watch: 4, off: 5 };
/** 사람 보기에 쓰는 것(접속자 목록 또는 채팅 줄에서) */
type Person = { uid: string; name: string } & Partial<OnlineUser>;
const TILE_ORDER: TileType[] = ['item', 'bless', 'curse', 'boost', 'jail', 'warp', 'fate', 'gauge', 'lucky', 'unlucky', 'weather', 'arena', 'joker', 'goal', 'flag'];
const pct = (r: number) => `${(r * 100).toFixed(r * 100 < 10 ? 1 : 0)}%`;

/** 조각 막대: 가진 조각 / 다음 레벨에 드는 조각 */
function shardBar(have: number, cost: number): HTMLElement {
  const full = have >= cost;
  return el('div', { class: `shard-bar${full ? ' full' : ''}` },
    el('i', { style: `width:${Math.min(100, Math.round((have / Math.max(1, cost)) * 100))}%` }),
    el('span', {}, `조각 ${have} / ${cost}`));
}
const two = (n: number) => String(n).padStart(2, '0');
/** 12/16 21:05 */
const when = (at: number) => { const d = new Date(at); return `${d.getMonth() + 1}/${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}`; };
/** 한 판의 결과 글: 개인전 'N등', 팀전·1:1 대결 '승리'·'패배', 도중에 나갔으면 '나감' */
const placeText = (r: MatchRecord) => (r.left ? '나감' : MODES[r.mode].versus ? (r.place === 1 ? '승리' : '패배') : `${r.place}등`);

export class Lobby {
  private readonly root: HTMLElement;
  private readonly host: LobbyHost;
  private tab: Tab = 'play';
  private selected: CharId = 'dao';
  private head!: HTMLElement;
  private body!: HTMLElement;
  private nav!: HTMLElement;
  private queueTimer: ReturnType<typeof setInterval> | null = null;
  private roomCode = '';
  private mode: ModeId;
  private board: BoardPick;
  /** 대전 탭 위쪽 마을 마당(한 번 만들어 계속 쓴다: 다시 그려도 걷던 자리 그대로) */
  private yard: LobbyYard | null = null;
  /** 뽑기 탭의 뽑기 기계 화면(다시 그려도 같은 것을 붙인다) */
  private stage: SummonStage | null = null;
  /** 광장 채팅·방 채팅(한 번 만들어 계속 쓴다: 다시 그려도 쓰던 글이 남는다) */
  private readonly plazaBox: ChatBox;
  private readonly roomBox: ChatBox;
  /** 방 채팅이 어느 방의 것인가(방이 바뀌면 비운다) */
  private chatRoom = '';
  /** 홈 마당 왼쪽 아래의 작은 투명 채팅 창(누르면 마당 위에 큰 채팅 창) */
  private readonly mini: MiniChat;
  private homeChat = false;
  private users: OnlineUser[] = [];
  private onlineCount = 0;
  /** 광장: 지금 하는 판(관전할 수 있는 것) */
  private liveMatches: LiveMatch[] = [];
  /** 서버에 광장을 열었다고 알렸다(접속자 목록을 받는 중) */
  private plazaSent = false;
  /** 홈 작은 채팅 창에 보일 광장 지난 글을 받아 두었다(연결마다 한 번) */
  private plazaPeeked = false;
  private tabBtns = new Map<Nav, HTMLButtonElement>();
  /** 아래 탭을 그린 때 에셋이 있었는지(시작할 때 에셋 확인보다 먼저 만들어지므로 그 뒤에 다시 그린다) */
  private navArt: boolean | null = null;
  /** '친구' 탭에서 마지막으로 본 화면 */
  private social: Social = 'plaza';
  /** 채팅 칸 4개(광장·방·길드 화면에 옮겨 붙인다) */
  private readonly hub: ChatHub;
  private readonly guildPage: GuildPage;
  /** 친구 탭에 넣고 있는 친구 코드 */
  private friendInput = '';
  /** '같이 하기': 방을 만든 뒤 이 친구를 부른다 */
  private pendingInvite: { uid: string; at: number } | null = null;
  /** 서버에서 받은 이번 시즌 랭킹과 마지막으로 물은 때 */
  private ranking: Extract<ServerMsg, { t: 'ranking' }> | null = null;
  private rankAsked = 0;
  /** 머리줄의 미션·우편 버튼과 그 창 */
  private readonly daily: DailyUi;
  /** 캐릭터 탭: 캐릭터 / 도감 / 카드 덱 / 꾸미기 */
  private charView: 'chars' | 'dex' | 'deck' | 'deco' = 'chars';
  private readonly decks: DeckEditor;
  private readonly decos: DecoEditor;
  private readonly dex: DexBook;
  /** 다이아 충전 창 */
  private readonly topUp: TopUp;

  constructor(root: HTMLElement, host: LobbyHost) {
    this.root = root;
    this.host = host;
    this.daily = new DailyUi({
      get profile() { return host.state.profile; },
      get online() { return host.state.net === 'online'; },
      send: (msg) => host.send(msg),
    });
    this.decks = new DeckEditor({
      get profile() { return host.state.profile; },
      get online() { return host.state.net === 'online'; },
      send: (msg) => host.send(msg),
      render: () => this.render(),
    });
    this.topUp = new TopUp(host);
    this.decos = new DecoEditor({
      get profile() { return host.state.profile; },
      get online() { return host.state.net === 'online'; },
      send: (msg) => host.send(msg),
      render: () => this.render(),
      topUp: () => this.topUp.open(),
    });
    this.dex = new DexBook({
      get profile() { return host.state.profile; },
      get online() { return host.state.net === 'online'; },
      send: (msg) => host.send(msg),
      render: () => this.render(),
      openChar: (id) => { this.selected = id; this.charView = 'chars'; this.body.scrollTop = 0; this.render(); },
    });
    ({ mode: this.mode, board: this.board } = loadPrefs());
    // 접고 펴기·화면 돌리기로 넓은 화면 ↔ 좁은 화면이 바뀌면 두 칸 / 한 칸으로 다시 놓는다
    onWideChange(() => this.render());
    this.head = el('header', { class: 'l-head' });
    this.body = el('main', { class: 'l-body' });
    this.nav = el('nav', { class: 'l-tabs' });
    root.append(this.head, this.body, this.nav);
    const myUid = () => this.host.state.uid;
    const mutedUntil = () => this.host.state.profile?.mutedUntil ?? 0;
    this.plazaBox = new ChatBox({
      placeholder: '광장에 이야기하기', channels: [{ id: 'plaza', label: '광장' }], myUid, empty: '아직 아무도 말하지 않았어요. 먼저 인사해 보세요!',
      onSend: (text) => this.host.send({ t: 'chat', ch: 'plaza', text }),
      onName: (l) => this.showPerson(this.personOf(l)),
      mutedUntil,
    });
    this.roomBox = new ChatBox({
      placeholder: '방 사람들에게 이야기하기', channels: [{ id: 'room', label: '방' }], myUid, empty: '방 사람들끼리만 보이는 채팅입니다',
      onSend: (text) => this.host.send({ t: 'chat', ch: 'room', text }),
      onName: (l) => this.showPerson(this.personOf(l)),
      mutedUntil,
    });
    const offline = () => (this.online ? '' : '서버에 연결된 뒤에 이야기할 수 있습니다');
    this.hub = new ChatHub({
      all: () => ({ box: this.plazaBox, off: offline }),
      team: () => ({ box: this.roomBox, off: () => offline() || (this.host.state.room ? '' : '방에 들어가면 같은 방 사람과 이야기해요') }),
      friend: () => this.host.chats.friendPane(),
      guild: () => this.host.chats.guildPane(),
    }, () => !this.root.hidden && this.hub.el.isConnected);
    this.hub.onUnread = () => { this.renderNav(); this.mini?.refresh(); };
    this.mini = new MiniChat({
      boxes: () => [this.plazaBox, host.chats.friendBox, host.chats.guildBox],
      myUid: () => host.state.uid,
      unread: () => this.hub.unreadOf('all') + this.hub.unreadOf('friend') + this.hub.unreadOf('guild'),
      onOpen: (latest) => this.openHomeChat(latest),
    });
    this.guildPage = new GuildPage({
      get guild() { return host.state.guild; },
      get guilds() { return host.state.guilds; },
      get uid() { return host.state.uid; },
      get profile() { return host.state.profile; },
      get online() { return host.state.net === 'online'; },
      send: (msg) => host.send(msg),
      render: () => this.render(),
      person: (m) => this.showPerson(this.personOfMember(m)),
    });
  }

  show(): void { this.root.hidden = false; }

  /** 탭 옮기기 */
  private go(tab: Tab): void {
    this.tab = tab;
    this.homeChat = false;
    if (isSocial(tab)) this.social = tab;
    if (tab === 'guild') this.guildPage.open();
    this.body.scrollTop = 0;
    this.render();
  }

  /** 안드로이드 뒤로가기: 다른 탭이면 홈으로 돌아가고 true */
  back(): boolean {
    if (this.root.hidden) return false;
    if (this.tab === 'play') {
      // 홈의 큰 채팅 창이 열려 있으면 작은 창으로
      if (!this.homeChat) return false;
      this.closeHomeChat();
      return true;
    }
    this.tab = 'play';
    this.body.scrollTop = 0;
    this.render();
    return true;
  }
  hide(): void {
    this.root.hidden = true;
    this.syncPlaza();
  }

  render(): void {
    this.syncPlaza();
    this.topUp.refresh();
    for (const box of [this.plazaBox, this.roomBox]) box.syncMute(); // 채팅 막힘(신고 누적)이 바뀌었을 수 있다
    this.host.chats.syncMute();
    if (this.root.hidden) return;
    const scroll = this.body.scrollTop;
    // 입력 중인 칸(채팅·방 코드)은 다시 그린 뒤에도 그대로 이어 쓰게 한다
    const active = document.activeElement;
    const keep = active instanceof HTMLInputElement && this.body.contains(active)
      ? { node: active, start: active.selectionStart, end: active.selectionEnd } : null;
    const room = this.host.state.room?.code ?? '';
    if (room !== this.chatRoom) { this.roomBox.clear(); this.chatRoom = room; }
    if (this.pendingInvite && (room || Date.now() - this.pendingInvite.at > 8000)) {
      if (room && this.host.state.room?.host) this.host.send({ t: 'invite', uid: this.pendingInvite.uid });
      this.pendingInvite = null;
    }
    if (this.tab === 'rank' && this.online && Date.now() - this.rankAsked > RANKING_ASK_MS) {
      this.rankAsked = Date.now();
      this.host.send({ t: 'ranking' });
    }
    this.renderHead();
    this.renderNav();
    this.daily.refresh();
    const content = this.tab === 'play' ? this.playTab() : this.tab === 'plaza' ? this.social2(this.plazaTab()) : this.tab === 'friends' ? this.social2(this.friendsTab())
      : this.tab === 'guild' ? this.social2(this.guildPage.view(this.chatCard('guild', 'guild')))
      : this.tab === 'rank' ? this.rankTab() : this.tab === 'chars' ? this.charsTab() : this.tab === 'summon' ? this.summonTab() : this.infoTab();
    this.body.classList.toggle('home', this.tab === 'play' && !(this.online && this.host.state.room));
    this.body.classList.toggle('summon', this.tab === 'summon');
    this.body.replaceChildren(twoPane(content));
    this.body.scrollTop = scroll;
    this.hub.reattached();
    if (keep?.node.isConnected) {
      keep.node.focus({ preventScroll: true });
      try { keep.node.setSelectionRange(keep.start, keep.end); } catch { /* 숫자 칸 등 */ }
    }
    this.yard?.wake();
    this.stage?.wake();
    this.syncQueueTimer();
  }

  private renderNav(): void {
    if (this.navArt !== hasArt()) {
      this.navArt = hasArt();
      this.tabBtns.clear();
      this.nav.replaceChildren();
      for (const [id, label] of NAV) {
        const b = el('button', { type: 'button', class: 'l-tab', 'data-tab': id }, navIcon(id), el('span', {}, label), el('i', { class: 'tab-badge' }));
        b.addEventListener('click', () => { sfx('click'); this.go(id === 'social' ? this.social : id); });
        this.nav.append(b);
        this.tabBtns.set(id, b);
      }
    }
    const cur = navOf(this.tab);
    for (const [id, b] of this.tabBtns) {
      b.classList.toggle('active', id === cur);
      const badge = b.querySelector('.tab-badge') as HTMLElement;
      const n = id === 'social' ? this.socialUnread() : id === 'chars' ? this.dex.pending() : 0;
      badge.textContent = n > 99 ? '99+' : String(n);
      badge.hidden = n === 0;
    }
  }

  /** 광장 탭을 보고 있는 동안만 서버에서 접속자 목록을 받는다 */
  private syncPlaza(): void {
    if (!this.online) { this.plazaSent = false; this.plazaPeeked = false; return; }
    // 광장 탭이나 홈의 큰 채팅 창을 보는 동안 광장 목록·지난 글을 받는다
    const want = (this.tab === 'plaza' || (this.tab === 'play' && this.homeChat)) && !this.root.hidden;
    if (!want && !this.plazaPeeked && this.tab === 'play' && !this.root.hidden && !this.host.state.room) {
      // 홈의 작은 채팅 창: 광장 지난 글만 한 번 받고 바로 닫는다(새 글은 광장을 열지 않아도 온다)
      this.plazaPeeked = true;
      this.host.send({ t: 'plaza', open: true });
      this.host.send({ t: 'plaza', open: false });
      this.plazaSent = false;
      return;
    }
    if (want) this.plazaPeeked = true;
    if (want === this.plazaSent) return;
    this.plazaSent = want;
    this.host.send({ t: 'plaza', open: want });
  }

  // ── 채팅·광장(앱이 서버 메시지를 넘겨준다) ──
  /** shown: 친구·길드 글은 앱이 먼저 채팅 창에 넣고 보이는 줄인지 알려 준다 */
  onChat(line: ChatLine, shown?: boolean): void {
    if (line.ch === 'plaza') shown = this.plazaBox.add(line);
    else if (line.ch === 'room') shown = this.roomBox.add(line);
    else if (line.ch !== 'friend' && line.ch !== 'guild') return;
    if (!shown) return;
    this.hub.note(line, this.host.state.uid);
    this.mini.refresh(true);
    // 귓속말은 채팅을 보고 있지 않으면 잠깐 알린다
    if (line.ch === 'friend' && !line.sys && line.uid !== this.host.state.uid && !this.root.hidden
      && !(this.hub.current === 'friend' && this.hub.el.isConnected)) toast(`${line.name}님의 귓속말: ${line.text}`);
  }

  /** 친구 탭 숫자: 안 읽은 채팅(전체·친구·길드)과 받은 친구 신청 */
  private socialUnread(): number {
    return this.hub.unreadOf('all') + this.hub.unreadOf('friend') + this.hub.unreadOf('guild') + this.friendRequests().length;
  }

  /** 채팅 칸 카드: place 마다 처음엔 want 칸을 연다(광장 → 전체, 방 → 팀, 길드 화면 → 길드) */
  private chatCard(place: string, want: HubTab): HTMLElement {
    this.hub.at(place, want);
    return toRight(el('section', { class: `card hub-card hub-${place} ${place === 'room' ? 'room-chat' : 'plaza-chat'}` },
      cardHead('채팅', helpButton('채팅', () => paras(
        '전체: 판 밖에 있는 모든 사람에게 보여요(판 안에서는 그 판의 모두).',
        '팀: 같은 방 사람에게 보여요(판 안에서는 우리 편, 팀전만).',
        '친구: 접속한 친구 한 명에게만 보내는 귓속말이에요. 받은 귓속말의 이름을 누르면 그 친구에게 답해요.',
        '길드: 접속한 길드원 모두에게 보여요.',
        '욕설·주소·전화번호는 가려지고, 채팅은 저장되지 않습니다. 이름을 누르면 친구 신청·차단·신고를 할 수 있어요.'))),
      this.hub.el));
  }

  /** 앱: 친구·길드 채팅의 이름을 눌렀다(판 밖에서) */
  personFromLine(l: ChatLine): void { this.showPerson(this.personOf(l)); }

  /** 길드 화면으로(채팅 칸의 '길드 찾기') */
  openGuild(): void { this.go('guild'); }

  /** 내 길드가 바뀌었다(서버 guild) */
  onGuild(): void {
    if (this.tab === 'guild') this.render();
    else if (this.hub.el.isConnected) this.hub.mount();
  }

  /** 길드 목록을 받았다(서버 guildList) */
  onGuildList(): void { if (this.tab === 'guild') this.render(); }

  onPlaza(m: Extract<ServerMsg, { t: 'plaza' }>): void {
    this.users = m.users;
    this.onlineCount = m.online;
    this.liveMatches = m.matches ?? [];
    if (m.history) { this.plazaBox.setLines(m.history); this.mini.refresh(); }
    if (this.tab === 'plaza') this.render();
  }

  /** 다른 사람이 방으로 불렀다. 차단한 사람이거나 이미 방·대전 줄에 있으면 넘긴다 */
  onInvite(m: Extract<ServerMsg, { t: 'invite' }>): void {
    const st = this.host.state;
    if (isBlocked(m.uid) || st.room || st.queue || this.root.hidden) return;
    sfx('turn');
    showModal(`${m.from}님이 불렀어요`, `${MODES[m.mode].name} 방(코드 ${m.code})에 들어갈까요?`, [
      { label: '차단', onClick: () => this.confirmBlock({ uid: m.uid, name: m.from }) },
      { label: '다음에', back: true },
      { label: '들어가기', primary: true, onClick: () => { this.tab = 'play'; this.host.send({ t: 'joinRoom', code: m.code }); } },
    ]);
  }

  /** 친구 목록이 바뀌었다(서버 friends) */
  onFriends(): void {
    if (this.tab === 'friends' || this.tab === 'plaza') this.render();
    else {
      this.renderNav();
      if (this.hub.el.isConnected && this.hub.current === 'friend') this.hub.mount(); // 받는 친구 고르기를 새로
    }
  }

  /** 친구 소식: 로비를 보고 있을 때만 잠깐 띄운다(못 보면 친구 탭 숫자로 남는다) */
  onFriendNote(m: Extract<ServerMsg, { t: 'friendNote' }>): void {
    if (isBlocked(m.uid) || this.root.hidden) return;
    if (m.kind === 'request') { sfx('turn'); toast(`${m.name}님이 친구 신청을 보냈어요`); }
    else if (m.kind === 'accepted') toast(`${m.name}님이 친구 신청을 받았어요`);
    else toast(`친구 ${m.name}님이 접속했어요`);
  }

  /** 오늘 처음 접속해 출석 도장을 찍었다(서버 attend) */
  onAttend(m: Extract<ServerMsg, { t: 'attend' }>): void {
    this.daily.showAttend(m);
  }

  /** 충전 기록을 받았다(서버 purchases) */
  onPurchases(): void { this.topUp.onHistory(); }

  /** 다이아 충전 창 */
  openTopUp(): void { this.topUp.open(); }

  /** 이번 시즌 랭킹을 받았다(서버 ranking) */
  onRanking(m: Extract<ServerMsg, { t: 'ranking' }>): void {
    this.ranking = m;
    if (this.tab === 'rank') this.render();
  }

  /** 받은 친구 신청(차단한 사람 것은 빼고) */
  private friendRequests(): Friend[] {
    return this.host.state.friends.filter((f) => f.rel === 'got' && !isBlocked(f.uid));
  }

  private get p(): Profile | null { return this.host.state.profile; }
  private get online(): boolean { return this.host.state.net === 'online'; }

  private renderHead(): void {
    const p = this.p;
    const net = this.host.state.net;
    const dot = el('span', { class: `net-dot ${net}`, title: net === 'online' ? '서버 연결됨' : net === 'connecting' ? '연결 중' : '오프라인' });
    const rank = this.myRank();
    const me = el('button', { type: 'button', class: 'l-me', 'aria-label': '내 정보' },
      portrait((p?.team[0] ?? 'bazzi') as CharId, 40),
      el('div', { class: 'l-me-text' }, el('span', { class: 'l-name' }, p?.name ?? '손님'),
        el('span', { class: 'l-me-sub' }, dot, tierPill(rank.points, 'mini'), `${rank.points}점`)));
    me.addEventListener('click', () => this.go('info'));
    const info = el('button', { type: 'button', class: 'icon-btn', 'aria-label': '정보·설정' }, uiIcon('person', '정보'));
    info.addEventListener('click', () => { sfx('click'); this.go('info'); });
    info.classList.toggle('on', this.tab === 'info');
    this.head.replaceChildren(me, walletHead(this.host, () => this.topUp.open()), info);
  }

  // ── 홈: 한 화면(마당 + 아래 시작 버튼들) ─────────────
  private playTab(): HTMLElement {
    const p = this.p;
    this.yard ??= new LobbyYard();
    this.yard.setChars((p?.team ?? ['dizni', 'dao', 'bazzi']) as CharId[], CHAR_IDS.filter((id) => p?.chars[id]), p?.name ?? '손님', p?.wear ?? {});
    const st = this.host.state;
    // 방(대기실)에 들어가 있으면 방 화면
    if (this.online && st.room) return this.roomView(st.room);
    const side = el('div', { class: 'home-side' }, ...this.daily.buttons());
    if (p && !p.tutorial && !st.queue) {
      side.prepend(sideButton(portrait('bazzi', 30), '튜토리얼', () => this.host.tutorial(), 0, 'hot'));
    }
    const stage = el('div', { class: 'home-stage' }, this.yard.el, side, this.teamPill());
    if (this.online) {
      if (this.homeChat) stage.append(this.homeChatPanel());
      else { this.mini.refresh(); stage.append(this.mini.el); }
    }
    return el('div', { class: 'tab-home' }, stage, this.dock());
  }

  /** 홈 마당 위의 큰 채팅 창(칸 4개). 닫으면 작은 투명 창으로 */
  private homeChatPanel(): HTMLElement {
    const close = el('button', { type: 'button', class: 'btn small' }, '닫기');
    close.addEventListener('click', () => this.closeHomeChat());
    return el('div', { class: 'home-chat' },
      el('div', { class: 'row m-chat-head' }, el('b', {}, '채팅'), el('div', { class: 'grow' }), close),
      this.hub.at('home', 'all').el);
  }

  /** 작은 채팅 창을 눌렀다: 가장 최근 글의 칸에 안 읽은 글이 있으면 그 칸으로 연다 */
  private openHomeChat(latest: HubTab | null): void {
    sfx('click');
    if (latest && this.hub.unreadOf(latest)) this.hub.preset('home', latest);
    this.homeChat = true;
    this.render();
    this.hub.scrollDown();
  }

  private closeHomeChat(): void {
    this.homeChat = false;
    this.render();
  }

  /** 홈 오른쪽 위: 내 팀 얼굴과 덱 이름(누르면 캐릭터 탭) */
  private teamPill(): HTMLElement {
    const p = this.p;
    const team = (p?.team ?? ['dizni', 'dao', 'bazzi']) as CharId[];
    const deck = p?.decks[p.deckSlot];
    const b = el('button', { type: 'button', class: 'home-team' },
      el('span', { class: 'ht-faces' }, ...team.map((id) => portrait(id, 30))),
      el('span', { class: 'ht-text' }, el('b', { class: 'disp' }, '내 팀'), el('small', {}, deck ? deck.name : '카드 덱')));
    b.addEventListener('click', () => { sfx('click'); this.charView = 'chars'; this.go('chars'); });
    return b;
  }

  /** 홈 아래: 판 방식 / 랭크전 시작 / 친구와 방·연습. 찾는 중·오프라인이면 그에 맞게 */
  private dock(): HTMLElement {
    const st = this.host.state;
    const mode = MODES[this.mode];
    const dock = el('div', { class: 'home-dock' });
    if (!this.online) {
      const retry = el('button', { type: 'button', class: 'btn small' }, '다시 연결');
      retry.addEventListener('click', () => this.host.reconnect());
      const practice = el('button', { type: 'button', class: 'btn primary big' }, '오프라인 연습', el('small', {}, `${mode.name} · AI와 · 보상 없음`));
      practice.addEventListener('click', () => this.practiceSheet());
      dock.append(el('div', { class: 'dock-note' }, el('span', { class: `net-dot ${st.net}` }),
        el('span', { class: 'grow' }, st.net === 'connecting' ? '서버에 연결하는 중…' : '서버에 연결할 수 없어요'), retry),
      this.modeRow(), practice);
      return dock;
    }
    if (st.queue) {
      const cancel = el('button', { type: 'button', class: 'btn' }, '취소');
      cancel.addEventListener('click', () => this.host.send({ t: 'cancel' }));
      // 더 기다리지 않고 빈자리를 AI 로 채워 바로 시작
      const now = el('button', { type: 'button', class: 'btn primary' }, '바로 시작');
      now.addEventListener('click', () => { now.disabled = true; this.host.send({ t: 'quickNow' }); });
      dock.append(el('div', { class: 'dock-queue' }, el('div', { class: 'spinner' }),
        el('div', { class: 'grow' }, el('b', { class: 'disp' }, `${MODES[st.queue.mode].name} 상대 찾는 중 ${st.queue.waiting}/${st.queue.need}`),
          el('small', { class: 'queue-left' }, this.queueText())), now, cancel));
      return dock;
    }
    const quick = el('button', { type: 'button', class: 'btn primary big' }, '랭크전 시작', el('small', {}, `${mode.name} · ${mode.seats}명`));
    quick.addEventListener('click', () => this.host.send({ t: 'quick', mode: this.mode }));
    const room = el('button', { type: 'button', class: 'btn' }, '친구와 방');
    room.addEventListener('click', () => this.roomSheet());
    const practice = el('button', { type: 'button', class: 'btn' }, '연습');
    practice.addEventListener('click', () => this.practiceSheet());
    // 이야기 판(혼자, 몬스터): 아직 한 번도 깨지 않았으면 NEW
    const fresh = !Object.keys(this.p?.story.stars ?? {}).length;
    const story = el('button', { type: 'button', class: 'btn story-btn' }, '이야기', fresh ? el('i', { class: 'new-badge' }, 'NEW') : '');
    story.addEventListener('click', () => { sfx('click'); openStoryMap({ profile: () => this.p, send: (m) => this.host.send(m) }); });
    dock.append(this.modeRow(), quick, el('div', { class: 'dock-row' }, story, room, practice));
    return dock;
  }

  /** 판 방식 한 줄(누르면 고르는 창) + 보상 ? */
  private modeRow(): HTMLElement {
    const m = MODES[this.mode];
    const b = el('button', { type: 'button', class: 'mode-btn' }, el('small', {}, '판 방식'), el('b', { class: 'disp' }, m.name),
      el('span', { class: 'mode-seats' }, `${m.seats}명`), el('i', { class: 'chev' }));
    b.addEventListener('click', () => { sfx('click'); this.modeSheet(); });
    return el('div', { class: 'mode-row' }, b, helpButton('보상', () => this.rewardHelp()));
  }

  private rewardHelp(): Node {
    return el('div', {},
      el('p', {}, `개인전 순위별 코인 ${PLACE_COINS.join(' / ')}`),
      el('p', {}, `팀전·1:1 대결 이긴 쪽 ${TEAM_COINS.win} / 진 쪽 ${TEAM_COINS.lose}`),
      el('p', {}, `전투에서 이길 때마다 +${WIN_COINS} · 상대 팀을 탈락시키면 +${KO_COINS}`),
      el('p', {}, '연습은 보상이 절반이고, 친선전(방)과 연습은 랭크 점수가 그대로예요.'),
      el('p', {}, `랭크전은 판 방식의 인원이 모이면 시작하고, ${QUEUE_SECONDS}초가 지나면 빈자리는 AI가 채워요.`));
  }

  /** 판 방식 고르기 창. onPick 이 있으면 방장이 방의 판 방식을 바꾼다 */
  private modeSheet(current: ModeId = this.mode, onPick?: (m: ModeId) => void): void {
    const list = el('div', { class: 'pick-list' });
    let close = () => {};
    for (const id of MODE_IDS) {
      const m = MODES[id];
      const b = el('button', { type: 'button', class: `pick-row${id === current ? ' on' : ''}` },
        el('span', { class: 'pick-name' }, el('b', { class: 'disp' }, m.name), el('em', {}, `${m.seats}명`)), el('small', {}, m.desc));
      b.addEventListener('click', () => {
        close();
        if (onPick) { onPick(id); return; }
        this.mode = id;
        this.savePrefs();
        this.render();
      });
      list.append(b);
    }
    close = showModal('판 방식', list, [{ label: '닫기', back: true }], { cls: 'sheet', dismissable: true });
  }

  /** 판(지도) 고르기 칸: 판 방식에 맞는 판만 */
  private boardGrid(mode: ModeId, pick: BoardPick, onPick: (b: BoardPick) => void): HTMLElement {
    const grid = el('div', { class: 'board-grid' });
    const current = boardIn(mode, pick);
    for (const id of boardChoices(mode)) {
      const b = el('button', { type: 'button', class: `board-pick b-${id}${id === current ? ' on' : ''}` }, el('b', {}, boardName(id)));
      b.addEventListener('click', () => onPick(id));
      grid.append(b);
    }
    return grid;
  }

  /** 방장: 방의 판 고르기 창 */
  private boardSheet(mode: ModeId, pick: BoardPick, onPick: (b: BoardPick) => void): void {
    let close = () => {};
    const box = el('div', { class: 'sheet-body' }, this.boardGrid(mode, pick, (b) => { close(); onPick(b); }),
      el('p', { class: 'muted' }, boardDesc(mode, boardIn(mode, pick))));
    close = showModal('판 고르기', box, [{ label: '닫기', back: true }], { cls: 'sheet', dismissable: true });
  }

  /** 연습 창: 판을 고르고 AI와 바로 시작 */
  private practiceSheet(): void {
    const mode = MODES[this.mode];
    let close = () => {};
    const box = el('div', { class: 'sheet-body' });
    const draw = () => {
      const board = boardIn(this.mode, this.board);
      const start = el('button', { type: 'button', class: 'btn primary big' }, '연습 시작',
        el('small', {}, `${mode.name} · AI ${mode.seats - 1}명 · ${this.online ? '보상 절반' : '보상 없음'}`));
      start.addEventListener('click', () => { close(); this.host.practice(this.mode, board); });
      box.replaceChildren(
        el('div', { class: 'sheet-line' }, el('span', { class: 'muted' }, '판 방식'), el('b', { class: 'disp' }, mode.name)),
        this.boardGrid(this.mode, this.board, (b) => { this.board = b; this.savePrefs(); draw(); }),
        el('p', { class: 'muted' }, boardDesc(this.mode, board)), start);
    };
    draw();
    close = showModal('연습', box, [], { cls: 'sheet', dismissable: true });
  }

  /** 친구와 방 창: 방 만들기 / 코드로 들어가기 */
  private roomSheet(): void {
    let close = () => {};
    const mode = MODES[this.mode];
    const create = el('button', { type: 'button', class: 'btn primary big' }, '방 만들기', el('small', {}, `${mode.name} · 친구를 불러 같이`));
    create.addEventListener('click', () => { close(); this.host.send({ t: 'createRoom', mode: this.mode }); });
    const code = el('input', { class: 'code-input grow', maxlength: '4', placeholder: '방 코드', autocapitalize: 'characters', autocomplete: 'off', value: this.roomCode });
    code.addEventListener('input', () => { this.roomCode = code.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); code.value = this.roomCode; });
    const join = el('button', { type: 'button', class: 'btn' }, '들어가기');
    join.addEventListener('click', () => {
      if (this.roomCode.length !== 4) { toast('방 코드 4글자를 넣어 주세요'); return; }
      close();
      this.host.send({ t: 'joinRoom', code: this.roomCode });
    });
    close = showModal('친구와 방', el('div', { class: 'sheet-body' }, create,
      el('div', { class: 'sheet-or' }, el('span', {}, '또는 방 코드로')), el('div', { class: 'row' }, code, join),
      el('p', { class: 'muted' }, '방에서 하는 판(친선전)은 랭크 점수가 바뀌지 않아요')), [{ label: '닫기', back: true }], { cls: 'sheet', dismissable: true });
  }

  private savePrefs(): void {
    storage.save(STORAGE_KEYS.playPrefs, JSON.stringify({ mode: this.mode, board: this.board }));
  }

  private queueText(): string {
    const q = this.host.state.queue;
    if (!q) return '';
    const left = Math.max(0, Math.ceil((q.at + q.seconds * 1000 - Date.now()) / 1000));
    return left > 0 ? `${left}초 뒤에는 빈자리를 AI로 채워 시작합니다` : '곧 시작합니다';
  }

  private syncQueueTimer(): void {
    const need = !!this.host.state.queue && this.tab === 'play' && !this.root.hidden;
    if (need && !this.queueTimer) {
      this.queueTimer = setInterval(() => {
        const n = this.body.querySelector('.queue-left');
        if (n) n.textContent = this.queueText();
      }, 500);
    } else if (!need && this.queueTimer) {
      clearInterval(this.queueTimer);
      this.queueTimer = null;
    }
  }

  /** 방(대기실): 위 방 코드·판, 가운데 자리, 아래 채팅과 시작 */
  private roomView(room: NonNullable<LobbyState['room']>): HTMLElement {
    const mode = MODES[room.mode];
    const team = mode.sideSize > 1;
    // 자리 = 붐힐 대기실처럼 네모 칸(그림 조각 slot) 안에 대표 캐릭터가 입은 차림 그대로(판 색으로) 서 있고, 아래에 이름.
    // 그림이 없으면 얼굴
    const pic = (m: RoomMember, color: number): HTMLElement => {
      const face = () => portrait(m.team[0].id, 44, '', color);
      if (!hasArt()) return face();
      const c = standingChar(m.team[0].id, m.wear, color, () => c.replaceWith(face()));
      return c;
    };
    const seat = (m: RoomMember | undefined, color: number, mine: boolean) => m
      ? el('div', { class: `room-seat${mine ? ' me' : ''}` },
        el('div', { class: 'seat-slot' }, pic(m, color), m.host ? el('small', { class: 'host' }, '방장') : ''),
        plateName(m.name, m.plate))
      : el('div', { class: 'room-seat empty' }, el('div', { class: 'seat-slot' }, el('b', { class: 'seat-ai' }, 'AI')), el('span', {}, '빈자리'));
    let list: HTMLElement;
    if (team) {
      list = el('div', { class: 'room-sides' });
      for (const side of [0, 1]) {
        const col = el('div', { class: `room-side s${side}` }, el('b', {}, SIDE_NAMES[side]));
        const who = room.members.map((m, i) => ({ m, i })).filter((x) => x.m.side === side);
        for (let k = 0; k < mode.sideSize; k++) col.append(seat(who[k]?.m, side, who[k]?.i === room.me));
        list.append(col);
      }
    } else {
      list = el('div', { class: 'room-seats' });
      for (let i = 0; i < mode.seats; i++) list.append(seat(room.members[i], i, i === room.me));
    }
    // 판 방식·판: 방장은 눌러서 바꾼다
    const rule = (label: string, value: string, onClick: (() => void) | null) => {
      const b = el('button', { type: 'button', class: `rule-chip${onClick ? ' can' : ''}` }, el('small', {}, label), el('b', { class: 'disp' }, value), onClick ? el('i', { class: 'chev' }) : '');
      if (onClick) b.addEventListener('click', () => { sfx('click'); onClick(); });
      else b.disabled = true;
      return b;
    };
    const head = el('section', { class: 'card room-head' },
      el('div', { class: 'room-code-box' }, el('small', {}, '방 코드'), el('div', { class: 'room-code' }, room.code)),
      el('div', { class: 'room-rules' },
        rule('판 방식', mode.name, room.host ? () => this.modeSheet(room.mode, (m) => this.host.send({ t: 'roomSet', mode: m })) : null),
        rule('판', boardName(boardIn(room.mode, room.board)), room.host ? () => this.boardSheet(room.mode, room.board, (b) => this.host.send({ t: 'roomSet', board: b })) : null)));
    const call = el('div', { class: 'room-call' });
    const callFriend = el('button', { type: 'button', class: 'btn small' }, '친구 부르기');
    callFriend.addEventListener('click', () => this.go('friends'));
    const invite = el('button', { type: 'button', class: 'btn small' }, '광장에서 부르기');
    invite.addEventListener('click', () => this.go('plaza'));
    call.append(callFriend, invite);
    if (team) {
      const swap = el('button', { type: 'button', class: 'btn small' }, '편 바꾸기');
      swap.addEventListener('click', () => this.host.send({ t: 'roomSide' }));
      call.append(swap);
    }
    const leave = el('button', { type: 'button', class: 'btn' }, '나가기');
    leave.addEventListener('click', () => this.host.send({ t: 'leave' }));
    let go: HTMLElement;
    if (room.host) {
      go = el('button', { type: 'button', class: 'btn primary big' }, '시작하기');
      go.addEventListener('click', () => this.host.send({ t: 'startRoom' }));
    } else go = el('div', { class: 'room-wait disp' }, '방장이 시작해요');
    return el('div', { class: 'tab-room' }, head,
      el('section', { class: 'card room' }, list, call),
      this.chatCard('room', 'team'),
      el('div', { class: 'room-actions' }, leave, go));
  }

  private teamCard(): HTMLElement {
    const p = this.p;
    const team = (p?.team ?? ['dizni', 'dao', 'bazzi']) as CharId[];
    const slots = el('div', { class: 'team-row' });
    team.forEach((id, i) => {
      const st = charStats(id, p?.chars[id] ?? 1);
      const role = i === 0 ? `주사위 ${st.atk} · 공격 ${st.power}` : i === 1 ? `방어 주사위 ${st.def}` : `작전 +${st.wit}`;
      slots.append(el('div', { class: 'team-slot' }, el('b', { class: 'pos' }, POSITIONS[i]), portrait(id, 48),
        el('span', {}, CHARACTERS[id].name), el('small', {}, `Lv.${p?.chars[id] ?? 1}`), el('small', {}, role)));
    });
    const hp = team.reduce((sum, id) => sum + charStats(id, p?.chars[id] ?? 1).hp, 0) + bondFx(bondsOf(team)).hp;
    const deck = p?.decks[p.deckSlot];
    const deckBtn = el('button', { type: 'button', class: 'btn small' }, '덱 고치기');
    deckBtn.addEventListener('click', () => { this.charView = 'deck'; this.decks.openActive(); this.go('chars'); });
    return el('section', { class: 'card' },
      cardHead('내 팀', el('span', { class: 'team-hp' }, `체력 ${hp}`), helpButton('팀 자리', () => paras(
        '공격 자리 캐릭터는 덤빌 때 주사위를 굴리고, 판 위에서 내 말이 됩니다.',
        '수비 자리 캐릭터는 공격을 막을 때 주사위를 굴립니다.',
        '작전 자리 캐릭터는 전투 값에 보너스를 더합니다.',
        `세 캐릭터의 체력을 더한 것이 팀 체력(지금 ${hp})입니다. 아래 캐릭터를 눌러 자리를 바꿀 수 있어요.`,
        '인연이 있는 캐릭터끼리 한 팀이면 판 내내 작은 보너스가 붙어요. 인연은 캐릭터 탭의 도감에서 볼 수 있어요.'))),
      slots, teamBonds(team),
      deck ? el('div', { class: 'deck-line' }, el('div', { class: 'grow' }, el('b', {}, `카드 덱 · ${deck.name}`), el('small', {}, deckMix(deck.cards))), deckBtn) : '');
  }

  /** 친구 탭: 위에 광장 / 친구 버튼 */
  private social2(view: HTMLElement): HTMLElement {
    const seg = el('div', { class: 'seg tab-seg' });
    const segs: [Social, string, number][] = [
      ['plaza', '광장', this.hub.unreadOf('all') + this.hub.unreadOf('friend')],
      ['friends', '친구', this.friendRequests().length],
      ['guild', '길드', this.hub.unreadOf('guild')],
    ];
    for (const [v, label, n] of segs) {
      const badge = el('i', { class: 'tab-badge' }, n > 99 ? '99+' : String(n));
      badge.hidden = n === 0;
      const b = el('button', { type: 'button', class: `btn${this.tab === v ? ' on' : ''}` }, label, badge);
      b.addEventListener('click', () => { if (this.tab !== v) this.go(v); });
      seg.append(b);
    }
    view.prepend(seg);
    return view;
  }

  // ── 광장 ──────────────────────────────────────────
  private plazaTab(): HTMLElement {
    const box = el('div', { class: 'tab-plaza' });
    if (!this.online) {
      const retry = el('button', { type: 'button', class: 'btn' }, '다시 연결');
      retry.addEventListener('click', () => this.host.reconnect());
      box.append(el('section', { class: 'card' }, el('p', { class: 'notice' }, '광장은 서버에 연결되어 있을 때 열립니다.'), el('div', { class: 'row' }, retry)),
        this.chatCard('plaza', 'all'));
      return box;
    }
    const me = this.host.state.uid;
    const inRoom = !!this.host.state.room;
    const strip = el('div', { class: 'user-strip' });
    const friends = new Set(this.host.state.friends.filter((f) => f.rel === 'friend').map((f) => f.uid));
    for (const u of this.users) {
      const tag = u.uid === me ? '나 · ' : friends.has(u.uid) ? '친구 · ' : '';
      const b = el('button', { type: 'button', class: `user-chip s-${u.state}${u.uid === me ? ' me' : ''}${friends.has(u.uid) ? ' friend' : ''}${isBlocked(u.uid) ? ' blocked' : ''}` },
        portrait(u.lead, 36), plateName(u.name, u.plate, 'b'), el('small', {}, `${tag}${STATE_LABEL[u.state]}`), u.points !== undefined ? tierPill(u.points, 'mini') : el('span'));
      b.addEventListener('click', () => this.showPerson(u));
      strip.append(b);
    }
    const more = this.onlineCount > this.users.length ? el('p', { class: 'muted' }, `그 밖에 ${this.onlineCount - this.users.length}명이 더 있어요`) : el('span');
    return el('div', { class: 'tab-plaza' },
      el('section', { class: 'card plaza-users' },
        cardHead(`접속 중 ${this.onlineCount}명`, el('small', { class: 'muted' }, inRoom ? '눌러서 방으로 부르기' : '눌러서 친구 신청')),
        this.users.length ? strip : el('p', { class: 'muted' }, '접속자 목록을 받는 중…'), more),
      this.liveCard(),
      this.chatCard('plaza', 'all'));
  }

  /** 광장: 지금 하는 판(랭크전·친선전). '관전'을 누르면 그 판을 본다 */
  private liveCard(): HTMLElement {
    const list = el('div', { class: 'live-list' });
    const can = this.canWatch();
    for (const m of this.liveMatches) {
      const faces = el('div', { class: 'live-faces' });
      for (const p of m.players) faces.append(el('span', { class: `live-face${p.bot ? ' bot' : ''}`, title: p.name }, portrait(p.lead, 26), el('small', {}, p.bot ? 'AI' : p.name)));
      const go = el('button', { type: 'button', class: 'btn small primary' }, '관전');
      go.disabled = !can;
      go.addEventListener('click', () => this.host.send({ t: 'watch', match: m.id }));
      list.append(el('div', { class: 'live-row' },
        el('div', { class: 'live-head' }, el('span', { class: `kind-pill k-${m.kind}` }, KIND_NAMES[m.kind]),
          el('b', {}, `${MODES[m.mode].name} · ${BOARDS[m.board].name}`), el('div', { class: 'grow' }),
          m.watchers ? el('small', { class: 'muted' }, `관전 ${m.watchers}`) : el('span'), go),
        faces));
    }
    return el('section', { class: 'card live-card' },
      cardHead(`지금 하는 판 ${this.liveMatches.length}`, can ? '' : el('small', { class: 'muted' }, '방·찾기 중엔 관전 못 해요')),
      this.liveMatches.length ? list : el('p', { class: 'muted' }, '지금 하는 판이 없어요'));
  }

  /** 방에 있거나 대전을 찾는 중이면 관전할 수 없다 */
  private canWatch(): boolean {
    const st = this.host.state;
    return this.online && !st.room && !st.queue;
  }

  /** 채팅 줄의 보낸 사람 → 접속자 목록에 있으면 그 정보까지 */
  private personOf(l: ChatLine): Person {
    return this.users.find((u) => u.uid === l.uid) ?? { uid: l.uid, name: l.name };
  }

  /** 친구 목록의 한 줄 → 사람 보기 */
  private personOfFriend(f: Friend): Person {
    return { uid: f.uid, name: f.name, lead: f.lead, games: f.games, firsts: f.firsts, ...(f.state !== 'off' ? { state: f.state } : {}), ...(f.points !== undefined ? { points: f.points } : {}) };
  }

  /** 길드원 한 줄 → 사람 보기 */
  private personOfMember(m: GuildMember): Person {
    return { uid: m.uid, name: m.name, lead: m.lead, games: m.games, ...(m.state !== 'off' ? { state: m.state } : {}), ...(m.points !== undefined ? { points: m.points } : {}) };
  }

  /** 귓속말: 그 친구를 받는 사람으로 하고 채팅 칸의 '친구'를 연다(방에 있으면 방 화면, 아니면 광장) */
  private whisper(uid: string): void {
    this.host.chats.whisperTo(uid);
    const room = !!this.host.state.room;
    this.hub.preset(room ? 'room' : 'plaza', 'friend');
    this.go(room ? 'play' : 'plaza');
  }

  /** 사람 보기: 전적, 친구 신청·수락·끊기, 방으로 부르기, 차단 */
  private showPerson(u: Person): void {
    const me = u.uid === this.host.state.uid;
    const blocked = isBlocked(u.uid);
    const fr = this.host.state.friends.find((f) => f.uid === u.uid);
    const state = u.state ?? (fr?.rel === 'friend' && fr.state !== 'off' ? fr.state : undefined);
    const relText = fr?.rel === 'friend' ? '친구' : fr?.rel === 'sent' ? '친구 신청을 보냈어요' : fr?.rel === 'got' ? '나에게 친구 신청을 보냈어요' : '';
    const stateText = state ? `지금: ${STATE_LABEL[state]}` : fr?.rel === 'friend' ? '지금은 접속하지 않았어요' : '지금은 광장 목록에 없어요';
    const btns = el('div', { class: 'person-actions' });
    const body = el('div', {},
      el('div', { class: 'person' },
        u.lead ? portrait(u.lead, 64) : el('span'),
        el('div', {}, el('b', {}, u.name),
          u.games !== undefined ? el('p', {}, `${u.games}판 · 1등 ${u.firsts ?? 0}번`) : el('span'),
          u.points !== undefined ? el('p', {}, tierPill(u.points), ` ${u.points}점 · 이번 시즌`) : el('span'),
          el('p', { class: 'muted' }, stateText),
          relText ? el('p', { class: 'friend-rel' }, relText) : el('span'),
          blocked ? el('p', { class: 'notice' }, '차단한 사람입니다') : el('span'))),
      btns);
    const close = showModal(me ? '나' : u.name, body, [{ label: '닫기', back: true }], { dismissable: true });
    if (me) { btns.remove(); return; }
    const add = (label: string, cls: string, fn: () => void) => {
      const b = el('button', { type: 'button', class: `btn ${cls}` }, label);
      b.addEventListener('click', () => { close(); fn(); });
      btns.append(b);
    };
    if (this.host.state.room && state === 'lobby' && !blocked) add('방으로 부르기', 'primary', () => this.host.send({ t: 'invite', uid: u.uid }));
    if (state === 'match' && this.canWatch()) add('관전하기', 'primary', () => this.host.send({ t: 'watch', uid: u.uid }));
    if (fr?.rel === 'friend' && fr.state !== 'off' && !blocked) add('귓속말', '', () => this.whisper(u.uid));
    if (!blocked && this.online) {
      if (!fr) add('친구 신청', 'primary', () => this.host.send({ t: 'friendAdd', uid: u.uid }));
      else if (fr.rel === 'got') add('친구 수락', 'primary', () => this.host.send({ t: 'friendAccept', uid: u.uid }));
      else if (fr.rel === 'sent') add('신청 취소', '', () => this.host.send({ t: 'friendRemove', uid: u.uid }));
      else add('친구 끊기', '', () => this.confirmUnfriend(fr));
    }
    if (blocked) add('차단 풀기', '', () => { unblock(u.uid); this.blocksChanged(); toast(`${u.name}님 차단을 풀었습니다`); });
    else add('차단', 'danger', () => this.confirmBlock(u));
    if (this.online) add('신고', '', () => openReport(u, (m) => this.host.send(m), { onBlock: () => { this.blocksChanged(); toast(`${u.name}님을 차단했습니다`); } }));
  }

  private confirmUnfriend(f: { uid: string; name: string }): void {
    showModal(`${f.name}님과 친구를 끊을까요?`, '서로의 친구 목록에서 빠집니다. 상대에게 따로 알리지 않습니다.', [
      { label: '취소', back: true },
      { label: '친구 끊기', danger: true, onClick: () => this.host.send({ t: 'friendRemove', uid: f.uid }) },
    ]);
  }

  private confirmBlock(u: { uid: string; name: string }): void {
    showModal(`${u.name}님을 차단할까요?`, '이 사람의 채팅 글과 부르기가 보이지 않습니다. 차단 목록은 이 기기에만 저장되고, 오른쪽 위 정보 버튼에서 풀 수 있습니다.', [
      { label: '취소', back: true },
      { label: '차단', danger: true, onClick: () => { block(u.uid, u.name); this.blocksChanged(); toast(`${u.name}님을 차단했습니다`); } },
    ]);
  }

  private blocksChanged(): void {
    this.plazaBox.refresh();
    this.roomBox.refresh();
    this.host.chats.refresh();
    this.render();
  }

  // ── 친구 ──────────────────────────────────────────
  private friendsTab(): HTMLElement {
    const box = el('div', { class: 'tab-friends' });
    const st = this.host.state;
    if (!this.online) {
      const retry = el('button', { type: 'button', class: 'btn' }, '다시 연결');
      retry.addEventListener('click', () => this.host.reconnect());
      box.append(el('section', { class: 'card' }, el('p', { class: 'notice' }, '친구는 서버에 연결되어 있을 때 볼 수 있습니다.'), el('div', { class: 'row' }, retry)));
      return box;
    }
    const all = st.friends;
    const got = this.friendRequests();
    const sent = all.filter((f) => f.rel === 'sent');
    const friends = all.filter((f) => f.rel === 'friend')
      .sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    // 친구 추가: 내 코드 알려 주기 / 친구 코드 넣기
    const code = formatFriendCode(st.friendCode);
    const copy = el('button', { type: 'button', class: 'btn small' }, '복사');
    copy.addEventListener('click', () => {
      const done = () => toast('친구 코드를 복사했어요');
      const fail = () => toast('복사하지 못했어요. 코드를 직접 알려 주세요');
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(code).then(done, fail);
      else fail();
    });
    const input = el('input', { class: 'code-input friend-input', maxlength: '9', placeholder: '친구 코드', autocapitalize: 'characters', autocomplete: 'off', value: this.friendInput });
    input.addEventListener('input', () => { this.friendInput = input.value.toUpperCase().replace(/[^0-9A-Z-]/g, '').slice(0, 9); input.value = this.friendInput; });
    const send = el('button', { type: 'button', class: 'btn' }, '신청');
    const submit = () => {
      const c = normalizeFriendCode(this.friendInput);
      if (!c) { toast('친구 코드 8글자를 넣어 주세요'); return; }
      if (c === st.friendCode) { toast('내 친구 코드예요. 친구의 코드를 넣어 주세요'); return; }
      this.host.send({ t: 'friendAdd', code: c });
      this.friendInput = '';
      input.value = '';
    };
    send.addEventListener('click', submit);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) submit(); });
    box.append(el('section', { class: 'card friend-add' },
      cardHead('친구 추가', helpButton('친구 추가', () => paras(
        '친구에게 내 코드를 알려 주거나 친구의 코드를 넣으세요.',
        '광장·방·판에서 이름을 눌러도 친구 신청을 할 수 있어요.',
        `친구는 ${FRIEND_MAX}명까지 둘 수 있어요.`))),
      el('div', { class: 'row' }, el('span', { class: 'muted' }, '내 친구 코드'), el('b', { class: 'friend-code' }, code || '받는 중…'), el('div', { class: 'grow' }), copy),
      el('div', { class: 'row' }, input, send)));

    if (got.length) {
      const list = el('div', { class: 'friend-list' });
      for (const f of got) {
        list.append(this.friendRow(f, `${f.games}판 · 1등 ${f.firsts}번`, [
          ['거절', '', () => this.host.send({ t: 'friendRemove', uid: f.uid })],
          ['수락', 'primary', () => this.host.send({ t: 'friendAccept', uid: f.uid })],
        ]));
      }
      box.append(el('section', { class: 'card' }, el('h3', {}, `받은 친구 신청 ${got.length}`), list));
    }

    const on = friends.filter((f) => f.state !== 'off').length;
    const list = el('div', { class: 'friend-list' });
    for (const f of friends) {
      const where = f.state === 'off' ? '접속 안 함' : f.state === 'room' && f.room ? `방 ${f.room}` : STATE_LABEL[f.state];
      const act = this.friendAction(f);
      list.append(this.friendRow(f, where, act ? [act] : []));
    }
    box.append(toRight(el('section', { class: 'card' },
      el('div', { class: 'row' }, el('h3', {}, `친구 ${friends.length}/${FRIEND_MAX}`), el('div', { class: 'grow' }), friends.length ? el('small', { class: 'muted' }, `접속 중 ${on}명`) : el('span')),
      friends.length ? list : el('p', { class: 'muted' }, '아직 친구가 없어요'))));

    if (sent.length) {
      const sl = el('div', { class: 'friend-list' });
      for (const f of sent) sl.append(this.friendRow(f, '답을 기다리는 중', [['취소', '', () => this.host.send({ t: 'friendRemove', uid: f.uid })]]));
      box.append(toRight(el('section', { class: 'card' }, el('h3', {}, `보낸 신청 ${sent.length}`), sl)));
    }
    return box;
  }

  /** 친구 한 줄: 얼굴·이름·상태와 버튼. 얼굴이나 이름을 누르면 사람 보기 */
  private friendRow(f: Friend, sub: string, actions: [string, string, () => void][]): HTMLElement {
    const who = el('button', { type: 'button', class: 'fr-who' }, portrait(f.lead, 40),
      el('div', { class: 'fr-info' }, el('b', {}, f.name, f.points !== undefined ? tierPill(f.points, 'mini') : ''), el('small', {}, sub)));
    who.addEventListener('click', () => this.showPerson(this.personOfFriend(f)));
    const acts = el('div', { class: 'fr-act' });
    for (const [label, cls, fn] of actions) {
      const b = el('button', { type: 'button', class: `btn small ${cls}` }, label);
      b.addEventListener('click', fn);
      acts.append(b);
    }
    return el('div', { class: `friend-row s-${f.rel === 'friend' ? f.state : 'off'}` }, who, acts);
  }

  /** 친구와 같이 하기: 내가 방에 있으면 부르기, 친구가 방에 있으면 들어가기, 둘 다 로비면 방을 만들고 부르기 */
  private friendAction(f: Friend): [string, string, () => void] | null {
    const st = this.host.state;
    if (st.queue) return null;
    if (f.state === 'match') return st.room ? null : ['관전', '', () => this.host.send({ t: 'watch', uid: f.uid })];
    if (st.room) {
      return f.state === 'lobby' ? ['부르기', 'primary', () => this.host.send({ t: 'invite', uid: f.uid })] : null;
    }
    if (f.state === 'room' && f.room) {
      const code = f.room;
      return ['방 들어가기', 'primary', () => { this.tab = 'play'; this.host.send({ t: 'joinRoom', code }); }];
    }
    if (f.state === 'lobby') {
      return ['같이 하기', 'primary', () => {
        this.pendingInvite = { uid: f.uid, at: Date.now() };
        this.tab = 'play';
        this.host.send({ t: 'createRoom', mode: this.mode });
      }];
    }
    return null;
  }

  // ── 랭킹 ──────────────────────────────────────────
  /** 이번 시즌 내 랭크(시즌이 바뀐 뒤 아직 접속하지 않았으면 넘긴 값으로 보여 준다) */
  private myRank(): Profile['rank'] {
    const p = this.p;
    return p ? rollSeason(p, Date.now()).profile.rank : { season: seasonOf(Date.now()), points: RANK_START, games: 0, wins: 0, best: RANK_START };
  }

  private rankTab(): HTMLElement {
    const box = el('div', { class: 'tab-rank' });
    const p = this.p;
    const now = Date.now();
    const season = seasonOf(now);
    const r = this.myRank();
    const tier = tierOf(r.points);
    const next = TIERS.find((t) => t.min > r.points);
    const left = seasonEnd(season) - now;
    const days = Math.floor(left / 86400_000);
    const leftText = days >= 1 ? `${days}일 남음` : `${Math.max(1, Math.ceil(left / 3600_000))}시간 남음`;

    // 이번 시즌: 내 등급·점수와 등급표
    const tiers = el('div', { class: 'tier-table' });
    for (const t of TIERS) {
      tiers.append(el('div', { class: `tier-cell${t.id === tier.id ? ' on' : ''}` }, tierPill(t), el('small', {}, `${t.min}점~`), el('small', {}, `보상 ${t.reward}`)));
    }
    box.append(el('section', { class: 'card season-card' },
      cardHead(seasonName(season), el('small', { class: 'muted' }, leftText), helpButton('랭크 점수', () => paras(
        '랭크전(빠른 대전)만 점수가 바뀝니다.',
        `개인전 1~4등 ${RANK_PLACE.map(signed).join(' / ')} · 팀전·1:1 대결 이김 ${signed(RANK_TEAM.win)} / 짐 ${signed(RANK_TEAM.lose)}`,
        'AI 하고만 한 판은 절반만 바뀌고, 도중에 나가면 꼴찌로 기록됩니다. 친선전(방)과 연습은 점수가 그대로예요.',
        `시즌은 매달 1일 0시(한국 시간)에 바뀝니다. 지난 시즌 등급만큼 코인을 받고, 새 시즌 점수는 ${RANK_START}점 쪽으로 절반 돌아갑니다.`))),
      el('div', { class: 'season-me' },
        tierPill(tier, 'big'),
        el('div', { class: 'season-info' },
          el('b', { class: 'season-points' }, `${r.points}점`),
          el('small', {}, r.games ? `이번 시즌 ${r.games}판 · 1등·승리 ${r.wins}번 · 최고 ${r.best}점` : '이번 시즌 랭크전을 아직 하지 않았어요'),
          el('small', {}, next ? `${next.name}까지 ${next.min - r.points}점` : '가장 높은 등급이에요!'))),
      tiers));

    // 순위표
    const rank = toRight(el('section', { class: 'card rank-card' }));
    const rk = this.ranking?.season === season ? this.ranking : null;
    if (!this.online) {
      rank.append(el('h3', {}, '랭킹'), el('p', { class: 'muted' }, '랭킹은 서버에 연결되어 있을 때 볼 수 있습니다.'));
    } else if (!rk) {
      rank.append(el('h3', {}, '랭킹'), el('p', { class: 'muted' }, '랭킹을 받는 중…'));
    } else {
      const meText = rk.me ? `내 순위 ${rk.me.rank}위` : '랭크전을 하면 순위에 올라요';
      const list = el('div', { class: 'rank-list' });
      for (const row of rk.top) list.append(this.rankRow(row));
      rank.append(cardHead(`랭킹 ${RANKING_MAX}`, el('b', { class: 'rank-me' }, meText)),
        rk.top.length ? list : el('p', { class: 'muted' }, '이번 시즌 랭크전을 한 사람이 아직 없어요. 첫 번째가 되어 보세요!'));
      if (rk.me && !rk.top.some((x) => x.uid === this.host.state.uid)) {
        rank.append(el('p', { class: 'muted' }, `나는 ${rk.me.rank}위(${rk.me.points}점)예요. 위쪽 ${RANKING_MAX}명만 보여 줍니다.`));
      }
    }
    box.append(rank);

    // 내 전적: 판 방식별
    const modes = el('div', { class: 'mode-stats' });
    for (const id of MODE_IDS) {
      const ms = p?.stats.modes[id];
      const g = ms?.games ?? 0;
      modes.append(el('div', {}, el('b', {}, MODES[id].name), el('span', {}, `${g}판`),
        el('small', {}, `${MODES[id].versus ? '승리' : '1등'} ${ms?.wins ?? 0}번${g ? ` · ${Math.round(((ms?.wins ?? 0) / g) * 100)}%` : ''}`)));
    }
    box.append(el('section', { class: 'card' }, cardHead('내 전적', el('small', { class: 'muted' }, `모두 ${p?.stats.games ?? 0}판 · 1등·승리 ${p?.stats.firsts ?? 0}번`)), modes));

    // 최근 판
    const recent = p?.recent ?? [];
    const rl = el('div', { class: 'recent-list' });
    for (const x of recent) {
      rl.append(el('div', { class: `recent-row k-${x.kind}${x.left ? ' left' : ''}` },
        el('span', { class: `kind-pill k-${x.kind}` }, KIND_NAMES[x.kind]),
        el('div', { class: 'recent-info' }, el('b', {}, `${placeText(x)} · ${MODES[x.mode].name}`), el('small', {}, `${BOARDS[x.board].name} · ${when(x.at)}`)),
        el('div', { class: 'recent-gain' },
          x.delta !== undefined ? el('b', { class: x.delta > 0 ? 'up' : x.delta < 0 ? 'down' : '' }, `${signed(x.delta)}점`) : el('span'),
          el('small', {}, `코인 +${x.coins}`))));
    }
    box.append(el('section', { class: 'card' }, el('h3', {}, `최근 판 ${recent.length}/${RECENT_MAX}`),
      recent.length ? rl : el('p', { class: 'muted' }, '아직 기록이 없어요')));

    // 지난 시즌
    if (p?.seasons.length) {
      const sl = el('div', { class: 'season-list' });
      for (const x of p.seasons) {
        sl.append(el('div', { class: 'season-row' }, tierPill(tierOf(x.points)), el('b', {}, seasonName(x.season)),
          el('small', {}, `${x.points}점 · ${x.games}판 · 보상 ${x.reward}코인`)));
      }
      box.append(el('section', { class: 'card' }, el('h3', {}, '지난 시즌'), sl));
    }
    return box;
  }

  /** 순위표 한 줄. 누르면 사람 보기 */
  private rankRow(row: RankRow): HTMLElement {
    const me = row.uid === this.host.state.uid;
    const b = el('button', { type: 'button', class: `rank-row${me ? ' me' : ''}${row.rank <= 3 ? ` top${row.rank}` : ''}` },
      el('b', { class: 'rk-no' }, String(row.rank)), portrait(row.lead, 32),
      el('div', { class: 'rk-name' }, el('b', {}, row.name), el('small', {}, `${row.games}판 · 1등·승리 ${row.wins}번`)),
      tierPill(row.points, 'mini'), el('b', { class: 'rk-pts' }, `${row.points}`));
    b.addEventListener('click', () => this.showPerson({ uid: row.uid, name: row.name, lead: row.lead, points: row.points }));
    return b;
  }

  // ── 캐릭터 ────────────────────────────────────────
  private charsTab(): HTMLElement {
    const p = this.p;
    const box = el('div', { class: 'tab-chars' });
    const seg = el('div', { class: 'seg char-seg tab-seg' });
    for (const [v, label] of [['chars', '캐릭터'], ['dex', '도감'], ['deck', '카드 덱'], ['deco', '꾸미기']] as const) {
      const n = v === 'dex' ? this.dex.pending() : 0;
      const badge = el('i', { class: 'tab-badge' }, String(n));
      badge.hidden = n === 0;
      const b = el('button', { type: 'button', class: `btn${this.charView === v ? ' on' : ''}` }, label, badge);
      b.addEventListener('click', () => {
        if (v === 'deck') this.decks.openActive();
        if (v === 'deco' && this.charView !== 'deco') this.decos.open();
        this.charView = v; this.body.scrollTop = 0; this.render();
      });
      seg.append(b);
    }
    box.append(seg);
    if (this.charView === 'dex') { box.append(this.dex.view()); return box; }
    if (this.charView === 'deck') { box.append(this.decks.view()); return box; }
    if (this.charView === 'deco') { box.append(this.decos.view()); return box; }
    box.append(this.teamCard());
    const grid = el('div', { class: 'char-grid' });
    for (const id of CHAR_IDS) {
      const lv = p?.chars[id];
      // 조각이 모여 레벨업할 수 있으면 UP 표시
      const canUp = !!lv && lv < MAX_LEVEL && (p?.shards[id] ?? 0) >= levelShards(lv);
      const up = el('i', { class: 'up-badge' }, 'UP');
      up.hidden = !canUp;
      const b = el('button', { type: 'button', class: `char-cell${lv ? '' : ' locked'}${this.selected === id ? ' sel' : ''}${p?.team.includes(id) ? ' inteam' : ''}` },
        portrait(id, 44), el('span', {}, CHARACTERS[id].name), el('small', {}, lv ? `Lv.${lv}` : '미보유'), up);
      b.addEventListener('click', () => { this.selected = id; this.render(); });
      grid.append(b);
    }
    box.append(el('section', { class: 'card' }, grid), toRight(this.charDetail(this.selected)));
    return box;
  }

  private charDetail(id: CharId): HTMLElement {
    const p = this.p;
    const def = CHARACTERS[id];
    const lv = p?.chars[id] ?? 0;
    const stats = charStats(id, Math.max(1, lv));
    const statRow = el('div', { class: 'stat-grid' },
      el('div', {}, el('small', {}, '체력'), el('b', {}, String(stats.hp))),
      el('div', {}, el('small', {}, '공격력'), el('b', {}, String(stats.power))),
      el('div', {}, el('small', {}, '공격 주사위'), el('b', {}, `${stats.atk}개`)),
      el('div', {}, el('small', {}, '방어 주사위'), el('b', {}, `${stats.def}개`)),
      el('div', {}, el('small', {}, '작전'), el('b', {}, `+${stats.wit}`)),
      el('div', {}, el('small', {}, '속성'), el('b', { style: `color:${hex(ELEMENT_COLOR[def.el])}` }, ELEMENT_NAMES[def.el])));
    const box = el('section', { class: 'card char-detail' },
      el('div', { class: 'row' }, portrait(id, 64),
        el('div', { class: 'cd-title' }, el('b', {}, def.name), el('span', { class: `rarity r-${def.rarity}` }, RARITY_NAMES[def.rarity]),
          el('small', {}, lv ? `Lv.${lv}` : '미보유'))),
      el('p', { class: 'muted' }, def.bio),
      statRow,
      el('p', {}, el('b', {}, `기술 · ${def.skill.name} (게이지 ${def.skill.cost}%, ${def.skill.when === 'battle' ? '전투 때 무작위' : '내 차례'})`), ` ${def.skill.desc}`),
      this.charBonds(id),
    );
    if (!lv || !p) {
      box.append(el('p', { class: 'notice' }, '뽑기에서 얻을 수 있습니다'));
      return box;
    }
    // 팀 자리
    const slotRow = el('div', { class: 'row slots' });
    POSITIONS.forEach((label, i) => {
      const b = el('button', { type: 'button', class: `btn small${p.team[i] === id ? ' on' : ''}` }, label);
      b.addEventListener('click', () => {
        if (!this.online) { toast('서버에 연결된 뒤에 바꿀 수 있습니다'); return; }
        const team = [...p.team];
        const j = team.indexOf(id);
        if (j === i) return;
        if (j >= 0) [team[i], team[j]] = [team[j], team[i]];
        else team[i] = id;
        this.host.send({ t: 'setTeam', team });
      });
      slotRow.append(b);
    });
    const dress = el('button', { type: 'button', class: 'btn small' }, '꾸미기');
    dress.addEventListener('click', () => { this.decos.open(id); this.charView = 'deco'; this.body.scrollTop = 0; this.render(); });
    box.append(el('div', { class: 'row' }, el('h4', { class: 'grow' }, '팀 자리'), dress), slotRow);
    // 레벨업: 그 캐릭터 조각으로(겹친 캐릭터가 나오면 생긴다)
    const have = p.shards[id] ?? 0;
    box.append(el('div', { class: 'row' }, el('h4', { class: 'grow' }, `${def.name} 조각`),
      helpButton('캐릭터 조각', () => paras(
        `뽑기나 선물에서 이미 가진 캐릭터가 나오면 그 캐릭터 조각을 받습니다(일반 ${DUPLICATE_SHARDS.common}개 · 희귀 ${DUPLICATE_SHARDS.rare}개 · 전설 ${DUPLICATE_SHARDS.legend}개).`,
        `조각을 모아 그 캐릭터의 레벨을 올립니다. Lv.1 에서 최고 레벨(Lv.${MAX_LEVEL})까지 조각 ${shardsToMax(1)}개가 듭니다.`,
        '최고 레벨이 되면 남은 조각과 그 뒤에 받는 조각은 반짝 조각이 됩니다. 반짝 조각은 뽑기 탭의 반짝 조각 상점에서 써요.'))));
    if (lv < MAX_LEVEL) {
      const cost = levelShards(lv);
      const next = lv + 1;
      box.append(shardBar(have, cost));
      const up = el('button', { type: 'button', class: 'btn primary' }, `레벨업 Lv.${next}`, el('small', {}, `조각 ${cost}개 · ${levelGain(next)}`));
      if (have < cost) up.disabled = true;
      up.addEventListener('click', () => {
        if (!this.online) { toast('서버에 연결된 뒤에 할 수 있습니다'); return; }
        this.host.send({ t: 'levelUp', id });
      });
      box.append(up);
      if (have < cost) box.append(el('p', { class: 'muted small' }, `뽑기에서 ${def.name}이(가) 또 나오면 조각 ${DUPLICATE_SHARDS[def.rarity]}개를 받아요`));
    } else {
      box.append(el('p', { class: 'notice' }, '최고 레벨입니다 · 조각은 반짝 조각이 되어 뽑기 탭 상점에서 써요'));
    }
    return box;
  }

  /** 캐릭터 정보의 인연 줄 */
  private charBonds(id: CharId): HTMLElement {
    const more = el('button', { type: 'button', class: 'btn small' }, '인연 도감');
    more.addEventListener('click', () => { sfx('click'); this.dex.open('bonds'); this.charView = 'dex'; this.body.scrollTop = 0; this.render(); });
    return el('div', { class: 'char-bonds' }, el('div', { class: 'row' }, el('h4', { class: 'grow' }, '인연'), more), charBondList(id, this.p?.team ?? []));
  }

  // ── 뽑기 ──────────────────────────────────────────
  /**
   * 뽑기 탭: 뽑기 연출 '물풍선 펑!'과 같은 오락실 색. 위는 뽑기 기계(연출 첫 장면과 같은 판 + 전구 테두리, summon-fx.ts SummonStage),
   * 가운데는 반짝 조각 상점(spark-shop.ts), 아래는 확률 정보(캐릭터마다 가졌는지·레벨·조각도 함께)
   */
  private summonTab(): HTMLElement {
    const p = this.p;
    const go = el('button', { type: 'button', class: 'btn primary big sm-go' }, '캐릭터 뽑기', el('small', {}, `${SUMMON_COST} 코인`));
    if (!p || p.coins < SUMMON_COST || !this.online) go.disabled = true;
    go.addEventListener('click', () => {
      // 결과가 오기 전에 두 번 누르지 않게(결과가 오면 다시 그리며 새 버튼이 된다. 오류로 안 오면 잠시 뒤 풀어 준다)
      go.disabled = true;
      setTimeout(() => { if (go.isConnected) go.disabled = false; }, 2500);
      this.host.send({ t: 'summon' });
    });
    let screen: Node | string = '';
    if (hasArt()) {
      this.stage ??= new SummonStage();
      const lead = p ? leadOf(p) : null;
      this.stage.set(lead, lead ? p?.wear?.[lead] : undefined);
      screen = this.stage.el;
    } else {
      const hero = uiPic('hero');
      if (hero) screen = el('img', { class: 'summon-hero', src: hero, alt: '' });
    }
    const owned = CHAR_IDS.filter((id) => p?.chars[id]).length;
    const rates = summonRates();
    const table = el('div', { class: 'rates' });
    for (const r of ['legend', 'rare', 'common'] as const) {
      table.append(el('div', { class: `rate-head r-${r}` }, `${RARITY_NAMES[r]} ${pct(RARITY_RATES[r])}`));
      for (const x of rates.filter((y) => CHARACTERS[y.id].rarity === r)) {
        const lv = p?.chars[x.id];
        const shards = p?.shards[x.id] ?? 0;
        const mine = lv
          ? el('i', { class: 'rate-own' }, `Lv.${lv}`, shards ? el('em', {}, ` · 조각 ${shards}`) : '')
          : el('i', { class: 'rate-own none' }, '없음');
        table.append(el('div', { class: `rate-row${lv ? '' : ' missing'}` }, portrait(x.id, 28), el('span', {}, CHARACTERS[x.id].name), mine, el('b', {}, pct(x.rate))));
      }
    }
    return el('div', { class: 'tab-summon' },
      el('section', { class: 'summon-machine' },
        el('div', { class: 'sm-head' },
          el('h3', { class: 'disp' }, '캐릭터 뽑기'),
          helpButton('캐릭터 뽑기', () => paras(
            `한 번에 ${SUMMON_COST} 코인으로 캐릭터 하나를 뽑습니다. 대표 캐릭터가 물풍선을 놓아 블록을 깨면, 블록에 숨어 있던 캐릭터가 나와요.`,
            `이미 가진 캐릭터가 나오면 그 캐릭터 조각을 받습니다(일반 ${DUPLICATE_SHARDS.common}개 · 희귀 ${DUPLICATE_SHARDS.rare}개 · 전설 ${DUPLICATE_SHARDS.legend}개). 조각으로 레벨을 올려요.`,
            '최고 레벨 캐릭터가 또 나오면 반짝 조각을 받아요. 아래 반짝 조각 상점에서 써요.',
            '코인은 판을 마치면 얻습니다(유료 판매 없음). 아래에 캐릭터마다 나올 확률이 있어요.'))),
        screen,
        el('div', { class: 'sm-info' },
          el('span', {}, '물풍선이 터지면 블록에 숨은 캐릭터가 나와요'),
          el('b', {}, `가진 캐릭터 ${owned} / ${CHAR_IDS.length}`)),
        go, this.online ? el('span') : el('p', { class: 'notice' }, '서버에 연결된 뒤에 뽑을 수 있어요')),
      p ? toRight(this.sparkShop(p)) : '',
      toRight(el('section', { class: 'card summon-rates' }, cardHead('확률 정보', el('small', { class: 'muted' }, '1회 뽑기')), table)));
  }

  /** 반짝 조각 상점 카드: 가진 반짝 조각, 설명, 물건 칸들 */
  private sparkShop(p: Profile): HTMLElement {
    const host = { online: this.online, send: (m: Parameters<LobbyHost['send']>[0]) => this.host.send(m) };
    return el('section', { class: 'card spark-shop' },
      cardHead('반짝 조각 상점',
        el('span', { class: 'l-coins ss-have', 'aria-label': `반짝 조각 ${p.sparks}개` }, sparkIcon(20), el('b', {}, String(p.sparks))),
        helpButton('반짝 조각 상점', () => paras(
          '최고 레벨(Lv.10) 캐릭터가 뽑기·선물에서 또 나오면 그 조각은 반짝 조각이 됩니다. 최고 레벨이 될 때 남은 조각도 반짝 조각이 돼요.',
          `반짝 조각으로 뽑기 1번(${SPARK_SUMMON.price}개, 한 주에 ${SPARK_SUMMON.perWeek}번), 원하는 캐릭터 조각(1개에 ${SPARK_SHARD.price}개, 한 주에 ${SPARK_SHARD.perWeek}개), 이번 주 꾸미기를 살 수 있어요.`,
          '이번 주 꾸미기는 매주 월요일 0시에 바뀝니다. 장식·물풍선·주사위는 고른 캐릭터에게, 이름표는 계정에 들어가요.',
          '반짝 조각은 돈으로 사거나 다른 사람에게 줄 수 없어요.'))),
      sparkShopBody(p, host));
  }

  /** 뽑기 결과: 붐힐 그림이 있으면 '물풍선 펑!' 연출(summon-fx.ts), 없거나 움직임 줄이기면 결과 창 */
  showSummon(r: Summoned): void {
    this.selected = r.id;
    this.render();
    const p = this.p;
    if (!p || !hasArt()) { this.summonModal(r); return; }
    const lv = p.chars[r.id] ?? 1;
    const lead = leadOf(p);
    void playSummonFx({
      id: r.id, duplicate: r.duplicate, shards: r.shards ?? DUPLICATE_SHARDS[CHARACTERS[r.id].rarity],
      have: p.shards[r.id] ?? 0, cost: lv < MAX_LEVEL ? levelShards(lv) : null, ...(r.spark ? { spark: p.sparks } : {}),
      lead, leadWear: lead ? p.wear?.[lead] : undefined, gotWear: p.wear?.[r.id],
    }, () => this.render()).then((shown) => { if (!shown) this.summonModal(r); });
  }

  private summonModal(r: Summoned): void {
    const def = CHARACTERS[r.id];
    const body = el('div', { class: 'summon-result' }, portrait(r.id, 96),
      el('b', {}, def.name), el('span', { class: `rarity r-${def.rarity}` }, RARITY_NAMES[def.rarity]));
    if (!r.duplicate) body.append(el('p', {}, '새 캐릭터를 얻었습니다! 도감에서 처음 만난 선물을 받을 수 있어요.'));
    else {
      const lv = this.p?.chars[r.id] ?? 1;
      const have = this.p?.shards[r.id] ?? 0;
      const got = r.shards ?? DUPLICATE_SHARDS[def.rarity];
      body.append(el('p', {}, r.spark ? `최고 레벨 캐릭터라 반짝 조각 ${got}개를 받았습니다` : `이미 있는 캐릭터라 조각 ${got}개를 받았습니다`));
      if (r.spark) body.append(el('p', { class: 'muted' }, `가진 반짝 조각 ${this.p?.sparks ?? 0}개 · 아래 반짝 조각 상점에서 써요`));
      else if (lv < MAX_LEVEL) {
        const cost = levelShards(lv);
        body.append(shardBar(have, cost));
        if (have >= cost) body.append(el('p', { class: 'ok-text' }, '레벨을 올릴 수 있어요! 캐릭터 화면에서 올려 보세요.'));
      }
    }
    showModal(r.spark ? '반짝 조각 획득!' : r.duplicate ? '조각 획득!' : '획득!', body, [{ label: '확인', primary: true, back: true }]);
  }

  // ── 정보 ──────────────────────────────────────────
  private infoTab(): HTMLElement {
    const p = this.p;
    const host = this.host;
    const rename = el('button', { type: 'button', class: 'btn small' }, '이름 바꾸기');
    rename.addEventListener('click', () => this.rename());
    const remove = el('button', { type: 'button', class: 'btn small danger' }, '계정 지우기');
    remove.addEventListener('click', () => this.deleteAccount());
    const privacy = privacyUrl();
    const privacyLink = privacy
      ? el('a', { class: 'btn small', href: privacy, target: '_blank', rel: 'noopener' }, '개인정보처리방침')
      : el('span', { class: 'muted' }, '개인정보처리방침은 출시 빌드에서 열립니다');
    const tiles = () => {
      const box = el('div', { class: 'legend' });
      for (const t of TILE_ORDER) {
        // 판에서 물건이 서는 칸은 그 물건 그림을(그림이 없으면 기호)
        const glyph = TILE_LOOK[t].glyph === '골' ? '' : TILE_LOOK[t].glyph;
        const chip = el('span', { class: `tile-chip t-${t}`, style: `--t:${hex(TILE_LOOK[t].color)}` }, isPadType(t) ? icon(padName(t), glyph, 20) : glyph);
        box.append(el('div', { class: 'legend-row' }, chip, el('b', {}, TILE_NAMES[t]), el('span', {}, TILE_HELP[t])));
      }
      return box;
    };
    const items = () => {
      const box = el('div', { class: 'legend' }, el('p', {}, `선물 상자·요정의 축복·운명의 주사위에서 얻고, ${HAND_MAX}장까지 들 수 있습니다. 내 차례 카드는 굴리기 전에 쓰고, 전투 카드는 전투 때 무작위로 나옵니다.`));
      for (const id of ITEM_IDS) box.append(el('div', { class: 'legend-row' }, cardIcon(id, 26), el('b', {}, ITEMS[id].name), el('span', {}, ITEMS[id].desc)));
      return box;
    };
    const guide = el('div', { class: 'guide-grid' });
    const add = (label: string, body: () => Node) => {
      const b = el('button', { type: 'button', class: 'btn' }, label);
      b.addEventListener('click', () => showModal(label, el('div', { class: 'help-body' }, body()), [{ label: '확인', primary: true, back: true }], { cls: 'help-modal', dismissable: true }));
      guide.append(b);
    };
    add('게임 방법', () => el('ol', { class: 'howto' }, ...HOW_TO_PLAY.map((t) => el('li', {}, t))));
    add('칸 설명', tiles);
    add('아이템 카드', items);
    guide.append(this.tutorialButton());
    return el('div', { class: 'tab-info' },
      el('section', { class: 'card' }, cardHead('내 정보', rename),
        el('p', {}, `${p?.name ?? '손님'} · ${p?.stats.games ?? 0}판 · 1등 ${p?.stats.firsts ?? 0}번`),
        ...this.accountInfo(),
        el('div', { class: 'row account-row' }, privacyLink, el('div', { class: 'grow' }), remove)),
      el('section', { class: 'card gift-card' }, cardHead('선물 코드', helpButton('선물 코드', () => paras(
        '이벤트나 소식에서 받은 코드를 넣으면 코인·캐릭터·꾸미기 선물을 바로 받아요.',
        '코드마다 한 계정이 한 번만 받을 수 있어요. 꾸미기 장식·물풍선·주사위는 대표 캐릭터(팀 첫 자리)가 받아요. 이미 가진 캐릭터나 꾸미기는 코인으로 바꿔 줘요.',
        '틀린 코드를 여러 번 넣으면 잠시 넣을 수 없어요.'))),
        giftCodeForm({ get online() { return host.state.net === 'online'; }, send: (msg) => host.send(msg) })),
      this.blockedCard(),
      toRight(el('section', { class: 'card' }, cardHead('소리', helpButton('소리', () => paras('배경음과 효과음은 이 게임을 위해 새로 만든 소리입니다. 붐힐 공식 사운드가 나오면 바꿀 예정입니다.'))), soundToggles())),
      toRight(el('section', { class: 'card' }, cardHead('게임 안내'), guide)),
      toRight(el('section', { class: 'card legal' },
        el('div', { class: 'content-id' }, CONTENT_ID_LABEL),
        el('p', {}, SOURCE_NOTICE_KO), el('p', {}, SOURCE_NOTICE_EN), el('p', {}, COPYRIGHT_TEXT),
        el('p', { class: 'muted' }, '글꼴: 배달의민족 주아(우아한형제들), 나눔스퀘어라운드(네이버) · SIL Open Font License 1.1 ', fontLicenseLink()),
        el('p', { class: 'muted' }, `버전 ${BUILD_ID} · 서버 ${serverUrl()}`))));
  }

  /** 정보 화면의 튜토리얼 단추(끝냈으면 '다시 하기') */
  private tutorialButton(): HTMLElement {
    const done = this.p?.tutorial === true;
    const b = el('button', { type: 'button', class: 'btn' }, done ? '튜토리얼 다시' : '튜토리얼', done ? '' : el('small', {}, `보상 ${TUTORIAL_COINS} 코인`));
    b.addEventListener('click', () => this.host.tutorial());
    return b;
  }

  /** 차단한 사람 목록(이 기기에만 저장) */
  private blockedCard(): HTMLElement {
    const list = blockedList();
    const card = el('section', { class: 'card' }, cardHead('차단한 사람', helpButton('차단', () => paras(
      '채팅에서 이름을 누르면 차단할 수 있어요.',
      '차단한 사람의 채팅 글과 부르기가 보이지 않습니다. 이 목록은 이 기기에만 저장됩니다.'))));
    if (!list.length) {
      card.append(el('p', { class: 'muted' }, '차단한 사람이 없어요'));
      return card;
    }
    for (const b of list) {
      const off = el('button', { type: 'button', class: 'btn small' }, '풀기');
      off.addEventListener('click', () => { unblock(b.uid); this.blocksChanged(); });
      card.append(el('div', { class: 'row blocked-row' }, el('span', {}, b.name), el('div', { class: 'grow' }), off));
    }
    return card;
  }

  /** 계정 종류(손님 / Google 계정 연결)와 로그인 버튼 */
  private accountInfo(): HTMLElement[] {
    const g = this.host.state.google;
    if (g.linked) {
      return [
        el('p', { class: 'account-kind linked' }, 'Google 계정 연결됨'),
        el('p', { class: 'muted' }, '기기를 바꾸거나 앱을 다시 설치해도 같은 Google 계정으로 로그인하면 이 기록을 되찾습니다. 1년 동안 접속하지 않으면 서버에서 지워집니다.'),
      ];
    }
    const text = '손님 계정입니다. 기록은 이 기기에 저장된 열쇠로 서버에 보관됩니다. 1년 동안 접속하지 않으면 서버에서 지워집니다.';
    if (!g.available) return [el('p', { class: 'muted' }, `${text} 앱을 지우면 다시 찾을 수 없습니다.`)];
    const login = googleButton(g.busy ? '로그인하는 중…' : 'Google 계정으로 로그인');
    login.disabled = g.busy;
    login.addEventListener('click', () => this.host.googleSignIn());
    return [
      el('p', { class: 'muted' }, `${text} Google 계정으로 로그인하면 기기를 바꾸거나 앱을 다시 설치해도 기록을 되찾을 수 있습니다.`),
      el('div', { class: 'row account-row' }, login),
    ];
  }

  /** 계정 지우기(서버의 프로필 삭제). 되돌릴 수 없어 한 번 더 묻는다 */
  private deleteAccount(): void {
    if (!this.online || !this.p) { toast('서버에 연결된 뒤에 지울 수 있습니다'); return; }
    showModal('계정을 지울까요?',
      `'${this.p.name}' 계정의 닉네임, 캐릭터, 코인, 전적이 서버에서 바로 지워지고 되돌릴 수 없습니다.${this.p.gems ? ` 남은 다이아 ${this.p.gems}개도 함께 사라지고 돌려받을 수 없습니다.` : ''}${this.host.state.google.linked ? ' Google 계정 연결도 함께 지워집니다.' : ''}`, [
        { label: '취소', primary: true, back: true },
        { label: '지우기', danger: true, onClick: () => { this.host.send({ t: 'deleteAccount' }); } },
      ]);
  }

  private rename(): void {
    if (!this.online) { toast('서버에 연결된 뒤에 바꿀 수 있습니다'); return; }
    const input = el('input', { class: 'name-input', maxlength: '10', value: this.p?.name ?? '' });
    const body = el('div', {}, input, el('p', { class: 'muted' }, '2~10자, 한글·영문·숫자·_'));
    const close = showModal('이름 바꾸기', body, [
      { label: '취소', back: true },
      {
        label: '바꾸기', primary: true, keepOpen: true, onClick: () => {
          const name = input.value.trim();
          if (!validName(name)) { toast('이름은 2~10자, 한글·영문·숫자·_만 쓸 수 있습니다'); return; }
          if (hasBadWord(name)) { toast('이름에 쓸 수 없는 말이 들어 있습니다'); return; }
          this.host.send({ t: 'rename', name });
          close();
        },
      },
    ]);
    setTimeout(() => input.focus(), 50);
  }
}

/** 정보 화면 '글꼴 라이선스': 글꼴 저작권 표기와 OFL 1.1 전문(글꼴을 앱에 담아 배포할 때 함께 보여야 한다, src/ui/font.ts) */
function fontLicenseLink(): HTMLElement {
  const b = el('button', { type: 'button', class: 'link-btn' }, '글꼴 라이선스');
  b.addEventListener('click', () => {
    showModal('글꼴 라이선스', el('pre', { class: 'license-text' }, fontLicense), [{ label: '닫기', back: true }], { cls: 'sheet', dismissable: true });
  });
  return b;
}
