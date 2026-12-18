/**
 * 작은 투명 채팅 창(사용자 요청 2026-12-18 '대화하지 않을 때는 투명한 채팅 창으로 작게').
 * 판 화면과 홈 마당의 왼쪽 아래에 최근 글 3줄만 [전체]·[팀]·[친구]·[길드] 꼬리표와 함께 반투명하게 보인다.
 * 누르면 큰 채팅 창(칸 4개)이 열린다. 새 글이 오면 잠깐 진해졌다가 다시 옅어진다.
 * 글은 따로 모으지 않고 채팅 창(ChatBox)들의 최근 줄을 시각 순서로 합쳐 보여 준다.
 */
import type { ChatLine } from '../shared/protocol.ts';
import type { ChatBox } from './chat-box.ts';
import { HUB_LABELS, hubTabOf, type HubTab } from './chat-hub.ts';
import { el } from './dom.ts';
import { icon } from './pics.ts';

/** 보이는 줄 수 */
const SHOW = 3;
/** 새 글이 온 뒤 진하게 보이는 시간 */
const FRESH_MS = 9000;

export interface MiniChatOptions {
  /** 글을 모을 채팅 창들 */
  boxes(): (ChatBox | null | undefined)[];
  myUid(): string;
  /** 눌렀다: 큰 채팅 창 열기(가장 최근 줄의 칸) */
  onOpen(latest: HubTab | null): void;
  /** 안 읽은 글 수(꼬리 숫자) */
  unread?(): number;
}

export class MiniChat {
  readonly el: HTMLElement;
  private readonly opts: MiniChatOptions;
  private readonly list: HTMLElement;
  private readonly badge: HTMLElement;
  private freshTimer = 0;
  private latest: HubTab | null = null;

  constructor(opts: MiniChatOptions) {
    this.opts = opts;
    this.list = el('div', { class: 'mc-lines' });
    this.badge = el('i', { class: 'tab-badge', hidden: '' });
    const head = el('div', { class: 'mc-head' }, icon('emote_hi', '', 18), el('span', {}, '채팅'), this.badge);
    this.el = el('div', { class: 'mini-chat', role: 'button', tabindex: '0', 'aria-label': '채팅 열기' }, this.list, head);
    const open = () => this.opts.onOpen(this.latest);
    this.el.addEventListener('click', open);
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    this.refresh();
  }

  /** 다시 모아 그린다. fresh: 새 글이 왔다(잠깐 진하게) */
  refresh(fresh = false): void {
    const lines = this.opts.boxes().flatMap((b) => b?.recent(SHOW * 4) ?? [])
      .filter((l) => !l.sys)
      .sort((a, b) => a.at - b.at || a.id - b.id)
      .slice(-SHOW);
    this.latest = lines.length ? hubTabOf(lines[lines.length - 1]) : null;
    const rows = lines.map((l) => this.row(l));
    if (fresh && rows.length) rows[rows.length - 1].classList.add('new');
    this.list.replaceChildren(...rows);
    this.el.classList.toggle('empty', !lines.length);
    const n = this.opts.unread?.() ?? 0;
    this.badge.textContent = n > 99 ? '99+' : String(n);
    this.badge.hidden = n === 0;
    if (fresh) {
      this.el.classList.add('fresh');
      if (this.freshTimer) clearTimeout(this.freshTimer);
      this.freshTimer = window.setTimeout(() => { this.freshTimer = 0; this.el.classList.remove('fresh'); }, FRESH_MS);
    }
  }

  private row(l: ChatLine): HTMLElement {
    const t = hubTabOf(l);
    const mine = l.uid === this.opts.myUid();
    const who = mine && l.ch === 'friend' && l.toName ? `나 → ${l.toName}` : mine ? '나' : l.name;
    return el('div', { class: `mc-line t-${t}${mine ? ' mine' : ''}` },
      el('b', { class: 'mc-tag' }, HUB_LABELS[t]),
      el('span', { class: 'mc-name' }, who),
      el('span', { class: 'mc-text' }, l.text));
  }
}
