/**
 * 앱 상태와 메시지 길잡이: 서버 연결 ↔ 로비 ↔ 판 화면.
 * 서버에 붙지 못하면 기기 안에서 연습 판(LocalMatch)을 돌린다.
 */
import { STORAGE_KEYS, serverUrl } from './config.ts';
import { Connection } from './net/connection.ts';
import { LocalMatch } from './net/local-match.ts';
import { TutorialMatch } from './net/tutorial-match.ts';
import { exitApp } from './platform/native.ts';
import { googleAvailable, googleSignIn as signInWithGoogle, googleSignOut } from './platform/google-sign-in.ts';
import { billingSupport, onPlayPurchase, playBuy, playConsume, playPending, playProducts, type PlayPurchaseInfo } from './platform/billing.ts';
import { localSaveStorage as storage } from './platform/storage.ts';
import { newProfile, repairProfile, type Profile, type SeasonRecord } from './shared/progression.ts';
import { seasonName, tierOf } from './shared/ranking.ts';
import { TUTORIAL_COINS } from './shared/tutorial.ts';
import { GEM_PACKS } from './shared/wallet.ts';
import type { ModeId } from './shared/data.ts';
import type { FriendRel } from './shared/friends.ts';
import type { BoardPick, ClientMsg, RecordSummary, ServerMsg } from './shared/protocol.ts';
import { Lobby, type LobbyHost, type LobbyState } from './ui/lobby.ts';
import { el } from './ui/dom.ts';
import { MatchView, type MatchHost } from './ui/match-view.ts';
import { SharedChats } from './ui/chat-hub.ts';
import { modalBack, showModal, toast } from './ui/modal.ts';
import { showUpdateRequired } from './ui/update-ui.ts';
import { giftFailed, showGift } from './ui/gift-ui.ts';
import { playBgm, sfx } from './audio/sound.ts';
import { icon, portrait } from './ui/pics.ts';
import { tierPill } from './ui/tier.ts';

function loadCachedProfile(): Profile | null {
  try {
    const raw = storage.load(STORAGE_KEYS.profile);
    return raw ? repairProfile(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export class App implements LobbyHost, MatchHost {
  readonly state: LobbyState;
  /** 친구(귓속말)·길드 채팅 창: 로비와 판 화면이 같이 쓴다 */
  readonly chats: SharedChats;
  private readonly conn: Connection;
  private readonly lobby: Lobby;
  private readonly matchRoot: HTMLElement;
  private match: MatchView | null = null;
  /** 판 도중에 끝난 시즌(판을 닫은 뒤 보상 창을 띄운다) */
  private seasonEnded: SeasonRecord | null = null;
  /** 판 도중에 찍힌 출석 도장(판을 닫은 뒤 알린다) */
  private attended: Extract<ServerMsg, { t: 'attend' }> | null = null;
  private local: LocalMatch | TutorialMatch | null = null;
  private kicked = false;
  /** 새 버전이 나와 끝내기만 남았다(자동 업데이트) */
  private outdated = false;
  private resumeTimer: ReturnType<typeof setTimeout> | null = null;
  /** 서버에 보낸 Google 로그인: 켤 때 저절로(auto) / 버튼(manual) */
  private googleAsk: 'auto' | 'manual' | null = null;
  /** 켤 때 저절로 하는 Google 로그인은 한 번만 */
  private googleAutoTried = false;
  /** 이 앱에서 방금 결제 창으로 산 결제(구매 토큰). 서버의 답을 알린다(다시 보내는 예전 결제는 조용히) */
  private freshBuys = new Set<string>();

  constructor(lobbyRoot: HTMLElement, matchRoot: HTMLElement) {
    this.matchRoot = matchRoot;
    this.state = {
      profile: loadCachedProfile(), net: 'offline', queue: null, room: null, google: { available: false, linked: false, busy: false }, uid: '', friends: [], friendCode: '',
      guild: null, guilds: null,
      pay: { server: false, support: 'web', prices: {}, history: null, busy: false },
    };
    this.chats = new SharedChats({
      send: (msg) => this.send(msg),
      myUid: () => this.state.uid,
      mutedUntil: () => this.mutedUntil(),
      online: () => this.state.net === 'online',
      friends: () => this.state.friends,
      guild: () => this.state.guild,
      onName: (l) => { if (this.match) this.match.nameMenu(l); else this.lobby.personFromLine(l); },
      openGuild: () => { if (!this.match) this.lobby.openGuild(); },
    });
    this.conn = new Connection(serverUrl(), () => storage.load(STORAGE_KEYS.token));
    this.conn.onMessage = (m) => this.onServer(m, false);
    this.conn.onStatus = (s) => {
      this.state.net = s;
      if (s !== 'online') { this.state.queue = null; this.state.room = null; }
      if (this.match && !this.match.local) this.match.setNet(s);
      this.lobby.render();
    };
    this.lobby = new Lobby(lobbyRoot, this);
  }

  start(): void {
    playBgm('lobby');
    this.lobby.show();
    this.lobby.render();
    if (!new URLSearchParams(location.search).has('offline')) this.conn.start();
    void googleAvailable().then((ok) => { this.state.google.available = ok; this.lobby.render(); });
    void this.loadBilling();
    // 앱이 다시 앞으로 오면 바로 다시 연결
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !this.kicked && this.state.net === 'offline') this.conn.reconnectNow();
    });
  }

  /**
   * 안드로이드 뒤로가기: 대화상자 닫기 → (판) 전체 지도 닫기·나가기 확인 → (로비) 대전 탭으로 → 게임 끝내기 확인.
   * 시작 화면에서도 같은 순서(끝내기 확인이 시작 화면 위에 뜬다)
   */
  back(): void {
    if (modalBack()) return;
    if (this.match) { this.match.back(); return; }
    if (this.lobby.back()) return;
    showModal('게임을 끝낼까요?', '언제든 다시 와서 주사위를 굴려 주세요!', [
      { label: '계속하기', primary: true, back: true },
      { label: '끝내기', danger: true, onClick: exitApp },
    ], { top: true });
  }

  send(msg: ClientMsg): boolean {
    if (this.local && (msg.t === 'act' || msg.t === 'leave' || msg.t === 'emote')) {
      this.local.handle(msg);
      return true;
    }
    if (this.conn.send(msg)) return true;
    toast('서버에 연결되어 있지 않습니다');
    return false;
  }

  practice(mode: ModeId, board: BoardPick): void {
    if (this.match) return;
    if (this.state.net === 'online') { this.send({ t: 'practice', mode, board }); return; }
    const profile = this.state.profile ?? newProfile('local', '나', Date.now());
    this.local = new LocalMatch(profile, (m) => this.onServer(m, true), mode, board);
  }

  /** 튜토리얼(기기 안에서 도는 따라 하기 판). 서버에 연결돼 있든 아니든 같다 */
  tutorial(): void {
    if (this.match || this.local) return;
    if (this.state.queue || this.state.room) { toast('대전을 찾거나 방에 있을 때는 할 수 없어요'); return; }
    storage.save(STORAGE_KEYS.tutorialAsked, '1');
    const profile = this.state.profile ?? newProfile('local', '나', Date.now());
    const tm = new TutorialMatch(profile, (m) => this.onServer(m, true));
    tm.onDone = () => this.tutorialDone();
    this.local = tm;
  }

  /** 튜토리얼을 그만둘 때 보상 설명 */
  tutorialNote(): string {
    return this.state.profile?.tutorial ? '' : `끝까지 하면 처음 한 번 ${TUTORIAL_COINS} 코인을 받아요. `;
  }

  /** 튜토리얼 끝: 처음이면 서버에 보상을 받으러 알리고(연결이 없으면 다음에), 완료 창 */
  private tutorialDone(): void {
    sfx('goal');
    const first = !this.state.profile?.tutorial;
    let reward = '보상은 처음 한 번만 받아요. 언제든 다시 해 볼 수 있어요.';
    if (first) {
      if (this.conn.send({ t: 'tutorialDone' })) reward = `보상으로 ${TUTORIAL_COINS} 코인을 받았어요!`;
      else {
        storage.save(STORAGE_KEYS.tutorialPending, '1');
        reward = `서버에 연결되면 ${TUTORIAL_COINS} 코인을 받아요.`;
      }
    }
    const body = el('div', { class: 'tutorial-done' }, portrait('bazzi', 72),
      el('p', {}, '주사위 굴리기, 카드, 덤비기와 전투, 기술 게이지까지 모두 해 봤어요. 이제 진짜 판에서 실력을 보여 주세요!'),
      first ? el('div', { class: 'reward-coins' }, icon('coin', '₩', 22), el('b', {}, `+${TUTORIAL_COINS}`)) : el('span'),
      el('p', { class: 'muted' }, reward));
    showModal('튜토리얼 완료!', body, [
      { label: '연습 판 하기', onClick: () => { this.endMatch(); this.practice('solo', 'random'); } },
      { label: '로비로', primary: true, back: true, onClick: () => this.endMatch() },
    ], { cls: 'result' });
  }

  /** 처음 접속한 이용자(판을 한 번도 안 했고 튜토리얼도 안 함)에게 한 번 권한다 */
  private offerTutorial(p: Profile): void {
    if (p.tutorial || p.stats.games > 0 || this.match || storage.load(STORAGE_KEYS.tutorialAsked)) return;
    storage.save(STORAGE_KEYS.tutorialAsked, '1');
    const body = el('div', { class: 'tutorial-done' }, portrait('bazzi', 72),
      el('p', {}, '한 판을 같이 해 보면서 하는 법을 알려 줄게요. 3분이면 충분해요!'),
      el('div', { class: 'reward-coins' }, icon('coin', '₩', 22), el('b', {}, `+${TUTORIAL_COINS}`)),
      el('p', { class: 'muted' }, '끝까지 하면 처음 한 번 코인을 받아요. 오른쪽 위 정보 버튼에서 언제든 할 수 있어요.'));
    showModal('처음 오셨나요?', body, [
      { label: '나중에', back: true },
      { label: '튜토리얼 하기', primary: true, onClick: () => this.tutorial() },
    ]);
  }

  // ── 다이아 충전(src/platform/billing.ts) ──
  /** 켤 때: 충전을 쓸 수 있는 앱인지, 상품 가격(Google Play 가 정한 이 기기의 통화·형식), 결제 창 밖에서 끝난 결제 받기 */
  private async loadBilling(): Promise<void> {
    const pay = this.state.pay;
    pay.support = await billingSupport();
    if (pay.support !== 'ok') { this.lobby.render(); return; }
    await onPlayPurchase((list) => this.sendPurchases(list));
    for (const p of await playProducts(GEM_PACKS.map((x) => x.id))) pay.prices[p.id] = p.price;
    this.lobby.render();
    if (this.state.net === 'online' && pay.server) await this.resendPurchases();
  }

  /** 끝내지 않은 결제를 서버로 다시 보낸다(결제한 뒤 서버의 답을 받기 전에 앱이 꺼졌거나 끊겼을 때) */
  private async resendPurchases(): Promise<void> {
    if (this.state.pay.support !== 'ok') return;
    this.sendPurchases(await playPending());
  }

  private sendPurchases(list: PlayPurchaseInfo[]): void {
    for (const p of list) if (!p.pending) this.conn.send({ t: 'purchase', data: p.data, signature: p.signature });
  }

  /** 충전 창의 상품 버튼: Google Play 결제 창 → 서버 확인 */
  async buyGems(id: string): Promise<void> {
    const pay = this.state.pay;
    if (pay.busy) return;
    if (pay.support === 'old') { toast('다이아 충전은 새 앱에서 할 수 있어요. Google Play 에서 앱을 업데이트해 주세요'); return; }
    if (pay.support !== 'ok') { toast('다이아 충전은 안드로이드 앱에서 할 수 있어요'); return; }
    if (this.state.net !== 'online' || !this.state.uid) { toast('서버에 연결된 뒤에 충전할 수 있어요'); return; }
    if (!pay.server) { toast('지금은 충전을 준비하고 있어요. 조금 뒤에 다시 해 주세요'); return; }
    pay.busy = true;
    this.lobby.render();
    const r = await playBuy(id, this.state.uid);
    pay.busy = false;
    this.lobby.render();
    if (r.ok) {
      for (const p of r.purchases) {
        if (p.pending) { toast('결제가 끝나면 다이아를 넣어 드려요'); continue; }
        this.freshBuys.add(p.token);
      }
      this.sendPurchases(r.purchases);
    } else if (r.reason === 'owned') {
      toast('전에 산 다이아를 먼저 받을게요');
      await this.resendPurchases();
    } else if (r.reason === 'error') toast('결제를 하지 못했어요. 잠시 뒤에 다시 해 주세요');
  }

  /** 서버의 충전 확인: 넣었으면(granted·done) Google Play 쪽 결제를 끝낸다 */
  private onPurchase(m: Extract<ServerMsg, { t: 'purchase' }>): void {
    const fresh = this.freshBuys.delete(m.token);
    if (m.state === 'granted' || m.state === 'done') { void playConsume(m.token); return; }
    if (fresh && m.message) toast(m.message);
  }

  /** 정보 화면의 'Google 계정으로 로그인' */
  async googleSignIn(): Promise<void> {
    const g = this.state.google;
    if (g.busy) return;
    if (this.state.net !== 'online') { toast('서버에 연결된 뒤에 로그인할 수 있습니다'); return; }
    g.busy = true;
    this.lobby.render();
    const r = await signInWithGoogle(true);
    if (r.ok && this.conn.send({ t: 'google', idToken: r.idToken })) {
      this.googleAsk = 'manual';
      return; // busy 는 서버 답에서 푼다
    }
    g.busy = false;
    this.lobby.render();
    if (r.ok) toast('서버에 연결되어 있지 않습니다');
    else if (r.reason === 'noaccount') toast('이 기기에서 쓸 수 있는 Google 계정이 없습니다');
    else if (r.reason === 'error') toast('Google 로그인을 하지 못했습니다. 잠시 뒤에 다시 해 주세요');
    else if (r.reason === 'unavailable') toast('이 앱에서는 Google 로그인을 쓸 수 없습니다');
    // cancelled: 이용자가 창을 닫았다 → 아무것도 하지 않음
  }

  /** 켤 때: 이 앱에 Google 로 로그인한 적 있는 기기면 묻지 않고 서버에 알린다(연결하거나 기록 되찾기) */
  private async googleAuto(): Promise<void> {
    if (this.googleAutoTried || this.state.google.linked) return;
    this.googleAutoTried = true;
    const r = await signInWithGoogle(false);
    if (r.ok && !this.state.google.linked && !this.googleAsk && this.conn.send({ t: 'google', idToken: r.idToken, auto: true })) this.googleAsk = 'auto';
  }

  private onGoogle(m: Extract<ServerMsg, { t: 'google' }>): void {
    const ask = this.googleAsk;
    this.googleAsk = null;
    this.state.google.busy = false;
    if (m.state === 'linked') {
      const was = this.state.google.linked;
      this.state.google.linked = true;
      if (!was) toast('Google 계정에 연결했습니다. 이제 기기를 바꿔도 기록을 되찾을 수 있어요');
    } else if (m.state === 'other') {
      this.askSwitch(m.other);
    } else if (ask === 'manual') {
      toast(m.message);
    }
    this.lobby.render();
  }

  /** Google 계정에 다른 기록이 있다: 그 기록으로 바꿀지 묻는다 */
  private askSwitch(other: RecordSummary): void {
    const me = this.state.profile;
    const lose = this.state.google.linked
      ? '지금 기록은 원래 연결된 Google 계정에 그대로 남습니다.'
      : `바꾸면 지금 이 기기의 손님 기록${me ? `('${me.name}')` : ''}은 지워지고 되돌릴 수 없습니다.${me?.gems ? ` 이 기록의 다이아 ${me.gems}개도 함께 사라집니다.` : ''}`;
    const body = el('div', {},
      el('p', { class: 'record-card' }, el('b', {}, other.name), ` · 코인 ${other.coins} · 캐릭터 ${other.chars}명 · ${other.games}판 · 1등 ${other.firsts}번`),
      el('p', {}, `이 기록으로 바꿀까요? ${lose}`));
    showModal('Google 계정에 다른 기록이 있어요', body, [
      { label: '지금 기록 계속하기', back: true },
      { label: '그 기록으로 바꾸기', primary: true, onClick: () => { if (this.send({ t: 'googleSwitch' })) this.googleAsk = 'manual'; } },
    ]);
  }

  reconnect(): void {
    if (this.outdated) return;
    this.kicked = false;
    this.conn.reconnectNow();
  }

  /**
   * 새 버전이 나왔다(게임 서버의 {t:'update'} 또는 updater 의 확인): 연결을 끊고 "업데이트가 필요합니다" →
   * 확인하면 게임 종료. 다음에 켜면 자동으로 업데이트된다(절대 규칙, CLAUDE.md)
   */
  updateRequired(): void {
    if (this.outdated) return;
    this.outdated = true;
    this.kicked = true;
    this.conn.stop();
    showUpdateRequired();
  }

  /** 내 공개 번호(판 채팅에서 내 글 표시) */
  myUid(): string { return this.state.uid; }
  friendRel(uid: string): FriendRel | null { return this.state.friends.find((f) => f.uid === uid)?.rel ?? null; }
  /** 채팅이 막힌 때까지(신고 누적) */
  mutedUntil(): number { return this.state.profile?.mutedUntil ?? 0; }

  /** 판 화면을 닫고 로비로 */
  endMatch(): void {
    this.match?.destroy();
    this.match = null;
    this.local?.stop();
    this.local = null;
    playBgm('lobby');
    this.lobby.show();
    this.lobby.render();
    if (this.seasonEnded) { this.showSeason(this.seasonEnded); this.seasonEnded = null; }
    if (this.attended) { this.lobby.onAttend(this.attended); this.attended = null; }
  }

  /** 지난 시즌이 끝났다: 등급과 받은 보상 코인(코인은 이미 프로필에 들어 있다) */
  private showSeason(x: SeasonRecord): void {
    sfx('goal');
    const body = el('div', { class: 'season-end' },
      tierPill(tierOf(x.points), 'big'),
      el('p', {}, `${x.points}점 · ${x.games}판 · 1등·승리 ${x.wins}번`),
      el('div', { class: 'reward-coins' }, icon('coin', '₩', 22), el('b', {}, `+${x.reward}`)),
      el('p', { class: 'muted' }, '새 시즌이 시작됐어요. 점수는 1000점 쪽으로 절반 돌아갔습니다.'));
    showModal(`${seasonName(x.season)} 끝!`, body, [{ label: '받기', primary: true, back: true }], { cls: 'result' });
  }

  private setProfile(p: Profile): void {
    this.state.profile = repairProfile(p);
    storage.save(STORAGE_KEYS.profile, JSON.stringify(this.state.profile));
  }

  private onServer(m: ServerMsg, fromLocal: boolean): void {
    switch (m.t) {
      case 'welcome': {
        const switched = this.googleAsk !== null && this.state.profile?.id !== m.profile.id;
        if (this.state.profile && this.state.profile.id !== m.profile.id) { this.chats.reset(); this.state.guild = null; this.state.guilds = null; }
        storage.save(STORAGE_KEYS.token, m.token);
        this.setProfile(m.profile);
        this.state.google.linked = m.google === true;
        this.state.uid = m.uid ?? '';
        this.state.pay.server = m.pay === true;
        if (this.state.pay.server) void this.resendPurchases();
        if (this.googleAsk) { this.googleAsk = null; this.state.google.busy = false; }
        if (switched) toast(`Google 계정의 기록('${m.profile.name}')을 불러왔습니다`);
        else void this.googleAuto();
        // 서버 없이 끝낸 튜토리얼의 보상
        if (storage.load(STORAGE_KEYS.tutorialPending)) {
          storage.remove(STORAGE_KEYS.tutorialPending);
          if (!m.profile.tutorial) this.conn.send({ t: 'tutorialDone' });
        }
        // 관전하다 끊겼으면 같은 판을 다시 본다(판이 끝났으면 아래에서 로비로)
        if (this.match?.watching) this.conn.send({ t: 'watch', match: this.match.id });
        // 판 도중 끊겼다 붙었는데 판이 돌아오지 않으면 그 사이 끝난 것
        if (this.match && !this.match.local) {
          if (this.resumeTimer) clearTimeout(this.resumeTimer);
          this.resumeTimer = setTimeout(() => {
            if (this.match && !this.match.local) { toast('연결이 끊긴 사이 판이 끝났습니다'); this.endMatch(); }
          }, 2500);
        }
        this.lobby.render();
        this.offerTutorial(this.state.profile!);
        break;
      }
      case 'google':
        this.onGoogle(m);
        break;
      case 'profile':
        this.setProfile(m.profile);
        this.match?.syncMute();
        this.chats.syncMute();
        if (m.summoned) this.lobby.showSummon(m.summoned);
        else { if (m.note) toast(m.note); this.lobby.render(); }
        break;
      case 'error':
        if (m.message.includes('다른 기기')) {
          this.kicked = true;
          this.conn.stop();
          showModal('접속이 끊겼습니다', '다른 기기에서 같은 계정으로 접속했습니다.', [{ label: '다시 연결', primary: true, onClick: () => this.reconnect() }]);
        } else {
          this.match?.onError();
          giftFailed();
          toast(m.message);
        }
        break;
      case 'gift':
        showGift(m.title, m.got);
        break;
      case 'purchase':
        this.onPurchase(m);
        break;
      case 'purchases':
        this.state.pay.history = m.list;
        this.lobby.onPurchases();
        break;
      case 'queue':
        this.state.queue = { mode: m.mode, waiting: m.waiting, need: m.need, seconds: m.seconds, at: Date.now() };
        this.lobby.render();
        break;
      case 'room':
        this.state.room = { code: m.code, host: m.host, mode: m.mode, board: m.board, members: m.members, me: m.me };
        this.lobby.render();
        break;
      case 'start':
        this.state.queue = null;
        this.state.room = null;
        if (this.resumeTimer) { clearTimeout(this.resumeTimer); this.resumeTimer = null; }
        if (this.match && this.match.id === m.matchId) { this.match.resume(m); break; }
        this.match?.destroy();
        this.lobby.hide();
        playBgm('board');
        this.match = new MatchView(this.matchRoot, this, m, fromLocal);
        if (m.tutorial && this.local instanceof TutorialMatch) this.match.attachCoach(this.local);
        break;
      case 'events':
        this.match?.onEvents(m);
        break;
      case 'seats':
        this.match?.onSeats(m.seats);
        break;
      case 'emote':
        this.match?.onEmote(m.seat, m.id);
        break;
      case 'chat': {
        const ch = m.line.ch;
        if (ch === 'match' || ch === 'side') this.match?.onChat(m.line);
        else if (ch === 'friend' || ch === 'guild') {
          // 귓속말·길드 글은 로비와 판이 같이 쓰는 창에 넣고 두 화면에 알린다(안 읽은 숫자)
          const shown = this.chats.add(m.line);
          this.lobby.onChat(m.line, shown);
          if (shown) this.match?.onChat(m.line);
        } else this.lobby.onChat(m.line);
        break;
      }
      case 'guild':
        this.state.guild = m.guild;
        if (m.history) this.chats.guildBox.setLines(m.history);
        this.lobby.onGuild();
        this.match?.refreshChat();
        break;
      case 'guildList':
        this.state.guilds = m.list;
        this.lobby.onGuildList();
        break;
      case 'plaza':
        this.lobby.onPlaza(m);
        break;
      case 'invite':
        if (!this.match) this.lobby.onInvite(m);
        break;
      case 'friends':
        this.state.friends = m.list;
        this.state.friendCode = m.code;
        this.lobby.onFriends();
        this.match?.refreshChat();
        break;
      case 'friendNote':
        this.lobby.onFriendNote(m);
        break;
      case 'ranking':
        this.lobby.onRanking(m);
        break;
      case 'watchEnd':
        this.match?.onWatchEnd(m.ranking);
        break;
      case 'watchers':
        this.match?.onWatchers(m.n);
        break;
      case 'season':
        if (this.match) this.seasonEnded = m.ended;
        else this.showSeason(m.ended);
        break;
      case 'attend':
        if (this.match) this.attended = m;
        else this.lobby.onAttend(m);
        break;
      case 'notice':
        toast(m.message);
        break;
      case 'result':
        if (!fromLocal) this.setProfile(m.profile);
        this.match?.onResult(m);
        break;
      case 'deleted':
        // 서버에서 지웠다: 기기의 열쇠와 프로필도 지우고, 바로 새 계정을 만들지 않게 연결을 멈춘다
        storage.remove(STORAGE_KEYS.token);
        storage.remove(STORAGE_KEYS.profile);
        this.state.profile = null;
        this.state.google.linked = false;
        this.state.friends = [];
        this.state.friendCode = '';
        this.state.guild = null;
        this.state.guilds = null;
        this.chats.reset();
        void googleSignOut(); // 다음에 켤 때 저절로 Google 로그인해서 새 계정에 다시 연결하지 않게
        this.kicked = true;
        this.conn.stop();
        this.lobby.render();
        showModal('계정을 지웠습니다', '서버와 이 기기에서 내 정보를 모두 지웠습니다. 다시 접속하면 새 손님 계정으로 시작합니다.', [
          { label: '닫기', back: true },
          { label: '새로 시작', primary: true, onClick: () => this.reconnect() },
        ]);
        break;
      case 'update':
        this.updateRequired();
        break;
      case 'left':
        if (this.match) this.endMatch();
        else { this.state.room = null; this.state.queue = null; this.lobby.render(); }
        break;
      default:
        break;
    }
  }
}
