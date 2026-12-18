/**
 * 채팅 칸 4개(전체·팀·친구·길드): 대기실(광장·방·길드 화면)과 판 화면이 같이 쓴다.
 *
 * - 전체: 대기실에서는 광장(판 밖의 모두), 판에서는 그 판의 모두
 * - 팀: 대기실에서는 같은 방 사람, 판에서는 우리 편(팀전만)
 * - 친구: 접속한 친구 한 명에게 귓속말(받는 친구를 고른다. 받은 귓속말의 이름을 누르면 그 친구에게 답한다)
 * - 길드: 접속한 길드원 모두
 * 친구·길드 채팅 창(SharedChats)은 앱에 하나만 두어 대기실과 판을 오가도 글이 이어진다.
 */
import type { ChatLine, ClientMsg, Friend, GuildInfo } from '../shared/protocol.ts';
import { ChatBox } from './chat-box.ts';
import { el } from './dom.ts';
import { toast } from './modal.ts';

export type HubTab = 'all' | 'team' | 'friend' | 'guild';
export const HUB_TABS: readonly HubTab[] = ['all', 'team', 'friend', 'guild'];
export const HUB_LABELS: Record<HubTab, string> = { all: '전체', team: '팀', friend: '친구', guild: '길드' };

/** 채팅 줄이 어느 칸의 것인지 */
export function hubTabOf(line: ChatLine): HubTab {
  return line.ch === 'room' || line.ch === 'side' ? 'team' : line.ch === 'friend' ? 'friend' : line.ch === 'guild' ? 'guild' : 'all';
}

/** 한 칸: 채팅 창과, 쓸 수 없을 때의 까닭, 창 위에 덧붙이는 것(친구: 받는 친구 고르기) */
export interface HubPane {
  box: ChatBox;
  off?(): string;
  top?(): HTMLElement | null;
}

export class ChatHub {
  readonly el: HTMLElement;
  private readonly body: HTMLElement;
  private readonly panes: Record<HubTab, () => HubPane>;
  private readonly visible: () => boolean;
  private readonly btns = new Map<HubTab, HTMLButtonElement>();
  private tab: HubTab;
  private readonly unread: Record<HubTab, number> = { all: 0, team: 0, friend: 0, guild: 0 };
  /** 마지막으로 붙인 곳(곳이 바뀌면 그곳에 맞는 칸을 먼저 연다) */
  private place = '';
  /** 안 읽은 수가 바뀌었을 때(아래 탭·채팅 단추 숫자) */
  onUnread?: () => void;

  constructor(panes: Record<HubTab, () => HubPane>, visible: () => boolean, first: HubTab = 'all') {
    this.panes = panes;
    this.visible = visible;
    this.tab = first;
    const bar = el('div', { class: 'hub-tabs', role: 'tablist' });
    for (const t of HUB_TABS) {
      const b = el('button', { type: 'button', class: 'hub-tab', role: 'tab', 'data-hub': t }, HUB_LABELS[t], el('i', { class: 'tab-badge', hidden: '' }));
      b.addEventListener('click', () => this.select(t));
      bar.append(b);
      this.btns.set(t, b);
    }
    this.body = el('div', { class: 'hub-body' });
    this.el = el('div', { class: 'chat-hub' }, bar, this.body);
    this.paintTabs();
  }

  get current(): HubTab { return this.tab; }

  /** place 에 붙인다: 처음 붙는 곳이면 want 칸을 연다(같은 곳에서 다시 그리면 고른 칸 그대로) */
  at(place: string, want: HubTab): this {
    if (place !== this.place) { this.place = place; this.tab = want; }
    this.mount();
    return this;
  }

  /** 다음에 place 에 붙을 때 t 칸을 연다(사람 보기의 '귓속말') */
  preset(place: string, t: HubTab): void { this.place = place; this.tab = t; }

  select(t: HubTab): void {
    this.tab = t;
    this.mount();
    this.focusLater();
  }

  /** 고른 칸의 창을 붙인다(화면을 다시 그리거나 사정이 바뀌었을 때도) */
  mount(): void {
    const pane = this.panes[this.tab]();
    const off = pane.off?.() ?? '';
    pane.box.setEnabled(!off, off);
    const top = pane.top?.() ?? null;
    this.body.replaceChildren(...(top ? [top] : []), pane.box.el);
    this.el.dataset.tab = this.tab;
    if (this.unread[this.tab]) { this.unread[this.tab] = 0; this.onUnread?.(); }
    this.paintTabs();
    if (this.el.isConnected) pane.box.reattached();
  }

  /** 고른 칸의 글 목록을 맨 아래로 */
  scrollDown(): void { this.panes[this.tab]().box.scrollDown(); }

  /** 화면에 다시 붙인 뒤: 보던 자리로 */
  reattached(): void { if (this.el.isConnected) this.panes[this.tab]().box.reattached(); }

  /** 새 글이 왔다: 그 칸을 보고 있지 않으면 안 읽은 수를 센다 */
  note(line: ChatLine, myUid: string): void {
    if (line.sys || line.uid === myUid) return;
    const t = hubTabOf(line);
    if (t === this.tab && this.visible()) return;
    this.unread[t]++;
    this.paintTabs();
    this.onUnread?.();
  }

  unreadOf(t: HubTab): number { return this.unread[t]; }
  /** 안 읽은 것 모두 */
  total(): number { return HUB_TABS.reduce((n, t) => n + this.unread[t], 0); }
  /** 이 칸의 안 읽은 수를 지운다(대기실에서 다른 곳으로 옮겨 보이게 되었을 때) */
  clear(t: HubTab): void { if (this.unread[t]) { this.unread[t] = 0; this.paintTabs(); this.onUnread?.(); } }

  private paintTabs(): void {
    for (const [t, b] of this.btns) {
      b.classList.toggle('on', t === this.tab);
      b.setAttribute('aria-selected', String(t === this.tab));
      const badge = b.querySelector('.tab-badge') as HTMLElement;
      const n = this.unread[t];
      badge.textContent = n > 99 ? '99+' : String(n);
      badge.hidden = n === 0 || t === this.tab;
    }
  }

  private focusLater(): void {
    // 휴대폰은 칸을 누를 때마다 자판이 올라오면 귀찮다: 넓은 화면(태블릿·PC)에서만 바로 입력 칸으로
    if (!matchMedia('(pointer: fine)').matches) return;
    const input = this.body.querySelector<HTMLInputElement>('.chat-input');
    if (input && !input.disabled) input.focus({ preventScroll: true });
  }
}

export interface SharedChatHost {
  send(msg: ClientMsg): boolean;
  myUid(): string;
  mutedUntil(): number;
  online(): boolean;
  friends(): Friend[];
  guild(): GuildInfo | null;
  /** 이름을 눌렀을 때(사람 보기) */
  onName(line: ChatLine): void;
  /** 길드 화면 열기(길드가 없을 때 '길드 찾기') */
  openGuild?(): void;
}

/** 친구(귓속말)·길드 채팅 창: 앱에 하나 */
export class SharedChats {
  readonly friendBox: ChatBox;
  readonly guildBox: ChatBox;
  private readonly host: SharedChatHost;
  /** 귓속말 받을 친구(공개 번호) */
  private target = '';
  private readonly picker: HTMLElement;

  constructor(host: SharedChatHost) {
    this.host = host;
    const myUid = () => host.myUid();
    const mutedUntil = () => host.mutedUntil();
    this.friendBox = new ChatBox({
      placeholder: '친구에게 귓속말', channels: [{ id: 'friend', label: '친구' }], myUid, mutedUntil,
      empty: '받을 친구를 고르고 귓속말을 보내 보세요. 받은 친구만 볼 수 있어요.',
      onSend: (text) => {
        const f = this.targetFriend();
        if (!f) { toast('귓속말을 받을 친구를 골라 주세요'); return false; }
        return host.send({ t: 'chat', ch: 'friend', text, to: f.uid });
      },
      onName: (l) => {
        if (l.uid === host.myUid()) return;
        // 받은 귓속말의 이름: 그 친구에게 답하기
        if (this.isOnlineFriend(l.uid)) { this.target = l.uid; this.paintPicker(); this.friendBox.focus(); }
        else host.onName(l);
      },
    });
    this.guildBox = new ChatBox({
      placeholder: '길드원에게 이야기하기', channels: [{ id: 'guild', label: '길드' }], myUid, mutedUntil,
      empty: '길드원끼리만 보이는 채팅이에요.',
      onSend: (text) => host.send({ t: 'chat', ch: 'guild', text }),
      onName: (l) => host.onName(l),
    });
    this.picker = el('div', { class: 'whisper-to' });
  }

  /** 서버에서 온 귓속말·길드 글. 보이는 줄이면 true */
  add(line: ChatLine): boolean {
    if (line.ch === 'friend') {
      const shown = this.friendBox.add(line);
      // 받는 친구를 아직 안 골랐으면 방금 귓속말을 보낸 친구로
      if (shown && line.uid !== this.host.myUid() && !this.targetFriend()) { this.target = line.uid; this.paintPicker(); }
      return shown;
    }
    if (line.ch === 'guild') return this.guildBox.add(line);
    return false;
  }

  /** 다른 계정이 되었다(계정 지우기·Google 기록 바꾸기) */
  reset(): void {
    this.target = '';
    this.friendBox.clear();
    this.guildBox.clear();
  }

  refresh(): void { this.friendBox.refresh(); this.guildBox.refresh(); }
  syncMute(): void { this.friendBox.syncMute(); this.guildBox.syncMute(); }

  /** 친구 귓속말을 이 친구에게 보내게 한다(사람 보기의 '귓속말') */
  whisperTo(uid: string): void { this.target = uid; this.paintPicker(); }

  friendPane(): HubPane {
    return {
      box: this.friendBox,
      off: () => (!this.host.online() ? '서버에 연결된 뒤에 귓속말을 보낼 수 있어요'
        : !this.onlineFriends().length ? '접속한 친구가 있을 때 귓속말을 보낼 수 있어요' : ''),
      top: () => { this.paintPicker(); return this.host.online() && this.onlineFriends().length ? this.picker : null; },
    };
  }

  guildPane(): HubPane {
    return {
      box: this.guildBox,
      off: () => (!this.host.online() ? '서버에 연결된 뒤에 이야기할 수 있어요' : !this.host.guild() ? '길드에 들어가면 길드원과 이야기할 수 있어요' : ''),
      top: () => {
        const g = this.host.guild();
        if (g || !this.host.online() || !this.host.openGuild) return g ? el('div', { class: 'hub-guild muted' }, `${g.name} · 접속 ${g.members.filter((m) => m.state !== 'off').length}/${g.members.length}명`) : null;
        const go = el('button', { type: 'button', class: 'btn small' }, '길드 찾기');
        go.addEventListener('click', () => this.host.openGuild?.());
        return el('div', { class: 'hub-guild row' }, el('span', { class: 'muted grow' }, '아직 길드가 없어요'), go);
      },
    };
  }

  private onlineFriends(): Friend[] {
    return this.host.friends().filter((f) => f.rel === 'friend' && f.state !== 'off');
  }
  private isOnlineFriend(uid: string): boolean { return this.onlineFriends().some((f) => f.uid === uid); }
  private targetFriend(): Friend | null { return this.onlineFriends().find((f) => f.uid === this.target) ?? null; }

  /** 받는 친구 고르기: 접속한 친구 이름 칩(누르면 그 친구에게) */
  private paintPicker(): void {
    const list = this.onlineFriends();
    if (list.length === 1 && !this.targetFriend()) this.target = list[0].uid;
    const chips = el('div', { class: 'whisper-chips' });
    for (const f of list) {
      const b = el('button', { type: 'button', class: `btn small${f.uid === this.target ? ' on' : ''}` }, f.name);
      b.addEventListener('click', () => { this.target = f.uid; this.paintPicker(); this.friendBox.focus(); });
      chips.append(b);
    }
    const to = this.targetFriend();
    this.friendBox.setPlaceholder(to ? `${to.name}님에게 귓속말` : '받을 친구를 고르세요');
    this.picker.replaceChildren(el('small', { class: 'muted' }, '받는 친구'), chips);
  }
}
