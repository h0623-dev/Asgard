/**
 * 채팅 창 하나(글 목록 + 입력 칸): 채팅 칸 4개(chat-hub.ts 전체·팀·친구·길드)가 칸마다 하나씩 쓴다.
 * 한 번 만들어 계속 쓴다(로비를 다시 그려도 쓰던 글과 입력 중인 글이 남는다).
 * 차단한 사람(blocks.ts)의 글은 보이지 않는다. 신고가 쌓여 채팅이 막힌 동안(mutedUntil)은 입력 칸을 막고 까닭을 보인다.
 * 한 줄은 얼굴(보낸 사람의 대표 캐릭터) + 이름 + 말풍선. 내 글은 오른쪽 노란 말풍선, 귓속말은 분홍, 우리 편은 초록,
 * 서버 알림은 가운데 작은 알약. 같은 사람이 2분 안에 이어 쓴 줄은 얼굴·이름을 빼고 말풍선만 붙인다.
 */
import { CHAT_MAX } from '../shared/chat.ts';
import type { ChatChannel, ChatLine } from '../shared/protocol.ts';
import { muteText } from '../shared/report.ts';
import { isBlocked } from './blocks.ts';
import { el } from './dom.ts';
import { portrait } from './pics.ts';

export interface ChatBoxOptions {
  placeholder: string;
  /** 보내기. 보냈으면 true(입력 칸을 비운다) */
  onSend(text: string, ch: ChatChannel): boolean;
  /** 보낼 곳(판: 전체·우리 편). 하나뿐이면 고르는 단추가 없다 */
  /** 고를 수 있는 채널(둘 이상이면 버튼). placeholder 가 있으면 그 채널을 고를 때 입력칸 안내가 바뀐다 */
  channels: { id: ChatChannel; label: string; placeholder?: string }[];
  /** 내 공개 번호(내 글 표시) */
  myUid(): string;
  /** 이름을 눌렀을 때(사람 보기·차단) */
  onName?(line: ChatLine): void;
  /** 글이 없을 때 보이는 말 */
  empty: string;
  /** 판 채팅: 보낸 자리의 색(CSS 색) */
  colorOf?(line: ChatLine): string | undefined;
  /** 채팅이 막힌 때까지(신고 누적, 0 이면 안 막힘) */
  mutedUntil?(): number;
}

const MAX_LINES = 120;
/** 같은 사람이 이만큼 안에 이어 쓰면 얼굴·이름을 빼고 붙인다 */
const JOIN_MS = 120_000;
/** 서버는 (모든 채팅을 합쳐) 1초에 한 번만 받는다. 그 안에 누르면 1초가 찰 때 보낸다 */
const SEND_GAP_MS = 1000;
let lastSend = 0;

const hhmm = (at: number) => {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export class ChatBox {
  readonly el: HTMLElement;
  private readonly opts: ChatBoxOptions;
  private readonly log: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly sendBtn: HTMLButtonElement;
  private readonly note: HTMLElement;
  private readonly bar: HTMLElement;
  private lines: ChatLine[] = [];
  private ch: ChatChannel;
  private chBtns: HTMLButtonElement[] = [];
  private wait = 0;
  private enabled = true;
  private offNote = '';
  private muteTimer = 0;
  /** 글 목록을 맨 아래로 내려 보고 있었다 / 위로 올려 읽던 자리(화면에서 떼었다 붙이면 스크롤이 처음으로 돌아간다) */
  private stuck = true;
  private savedTop = 0;

  constructor(opts: ChatBoxOptions) {
    this.opts = opts;
    this.ch = opts.channels[0].id;
    this.log = el('div', { class: 'chat-log', role: 'log', 'aria-live': 'polite' });
    this.input = el('input', { class: 'chat-input', maxlength: String(CHAT_MAX), placeholder: opts.channels[0].placeholder ?? opts.placeholder, enterkeyhint: 'send', autocomplete: 'off' });
    this.sendBtn = el('button', { type: 'button', class: 'btn small chat-send' }, '보내기');
    this.note = el('p', { class: 'chat-note notice' });
    this.note.hidden = true;
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); this.submit(); }
    });
    this.sendBtn.addEventListener('click', () => this.submit());
    this.log.addEventListener('scroll', () => {
      if (!this.log.isConnected) return;
      this.savedTop = this.log.scrollTop;
      this.stuck = this.atBottom();
    }, { passive: true });
    const bar = el('div', { class: 'chat-bar' });
    if (opts.channels.length > 1) {
      const seg = el('div', { class: 'chat-ch' });
      for (const c of opts.channels) {
        const b = el('button', { type: 'button', class: `btn small${c.id === this.ch ? ' on' : ''}` }, c.label);
        b.addEventListener('click', () => {
          this.ch = c.id;
          this.input.placeholder = c.placeholder ?? opts.placeholder;
          this.chBtns.forEach((x, i) => x.classList.toggle('on', opts.channels[i].id === c.id));
        });
        this.chBtns.push(b);
        seg.append(b);
      }
      bar.append(seg);
    }
    bar.append(this.input, this.sendBtn);
    this.bar = bar;
    this.el = el('div', { class: 'chat-box' }, this.log, this.note, bar);
    this.paint();
    this.apply();
  }

  /** 새 글 한 줄. 차단한 사람이면 넣지 않는다. 보이는 줄이면 true */
  add(line: ChatLine): boolean {
    if (!line.sys && isBlocked(line.uid)) return false;
    if (this.lines.some((l) => l.id === line.id && l.ch === line.ch && l.at === line.at)) return false;
    const stick = this.stuck || this.atBottom();
    this.lines.push(line);
    if (this.lines.length > MAX_LINES) this.lines.splice(0, this.lines.length - MAX_LINES);
    if (this.lines.length === 1 || this.log.childElementCount >= MAX_LINES) this.paint();
    else {
      // 새로 온 줄만 살짝 떠오른다(다시 그릴 때마다 모든 줄이 움직이지 않게 끝나면 뗀다)
      const row = this.row(line, this.lines[this.lines.length - 2]);
      row.classList.add('new');
      row.addEventListener('animationend', () => row.classList.remove('new'), { once: true });
      this.log.append(row);
    }
    if (stick || line.uid === this.opts.myUid()) this.scrollDown();
    return true;
  }

  /** 글 목록을 통째로 바꾼다(광장을 열 때 서버가 준 지난 글) */
  setLines(lines: ChatLine[]): void {
    this.lines = lines.filter((l) => l.sys || !isBlocked(l.uid)).slice(-MAX_LINES);
    this.paint();
    this.scrollDown();
  }

  clear(): void {
    this.lines = [];
    this.paint();
  }

  /** 최근 n 줄(작은 채팅 창) */
  recent(n: number): ChatLine[] { return this.lines.slice(-n); }

  /** 차단 목록이 바뀌었을 때 다시 그린다 */
  refresh(): void {
    this.lines = this.lines.filter((l) => l.sys || !isBlocked(l.uid));
    this.paint();
  }

  /** 보낼 수 없을 때(오프라인 등) 입력을 막고 까닭을 보인다 */
  setEnabled(ok: boolean, note = ''): void {
    this.enabled = ok;
    this.offNote = note;
    this.apply();
  }

  /** 채팅 막힘(신고 누적)을 다시 본다(프로필이 바뀌었을 때) */
  syncMute(): void { this.apply(); }

  private apply(): void {
    const until = this.opts.mutedUntil?.() ?? 0;
    const muted = until > Date.now();
    this.input.disabled = !this.enabled || muted;
    this.sendBtn.disabled = !this.enabled || muted;
    const note = !this.enabled ? this.offNote : muted ? muteText(until) : '';
    this.note.hidden = !note;
    this.note.textContent = note;
    // 쓸 수 없는 칸(방 밖·길드 없음 등)은 입력 줄 대신 안내 글만 둔다
    this.bar.hidden = !this.enabled;
    if (this.muteTimer) { clearTimeout(this.muteTimer); this.muteTimer = 0; }
    if (muted) this.muteTimer = window.setTimeout(() => { this.muteTimer = 0; this.apply(); }, Math.min(until - Date.now() + 500, 2 ** 31 - 1));
  }

  focus(): void { this.input.focus(); }
  /** 입력 칸 안내 글 바꾸기(귓속말: 받는 친구 이름) */
  setPlaceholder(text: string): void { this.input.placeholder = text; }
  /** 맨 아래로 */
  scrollDown(): void {
    this.stuck = true;
    requestAnimationFrame(() => { this.log.scrollTop = this.log.scrollHeight; });
  }

  /** 화면에 다시 붙였을 때: 보던 자리로(맨 아래를 보고 있었으면 맨 아래로) */
  reattached(): void {
    const top = this.savedTop;
    this.log.scrollTop = this.stuck ? this.log.scrollHeight : top;
  }

  private atBottom(): boolean {
    return this.log.scrollHeight - this.log.scrollTop - this.log.clientHeight < 40;
  }

  private submit(): void {
    const text = this.input.value.trim();
    if (!text || this.input.disabled || !this.el.isConnected) return;
    const now = Date.now();
    if (now - lastSend < SEND_GAP_MS) {
      if (!this.wait) this.wait = window.setTimeout(() => { this.wait = 0; this.submit(); }, SEND_GAP_MS - (now - lastSend) + 20);
      return;
    }
    if (this.opts.onSend(text, this.ch)) {
      lastSend = now;
      this.input.value = '';
    }
  }

  private paint(): void {
    if (!this.lines.length) { this.log.replaceChildren(el('p', { class: 'chat-empty muted' }, this.opts.empty)); return; }
    this.log.replaceChildren(...this.lines.map((l, i) => this.row(l, this.lines[i - 1])));
  }

  private row(l: ChatLine, prev?: ChatLine): HTMLElement {
    if (l.sys) return el('div', { class: 'cl sys' }, el('span', { class: 'cl-text' }, l.text));
    const mine = l.uid === this.opts.myUid();
    const join = !!prev && !prev.sys && prev.uid === l.uid && prev.ch === l.ch && (prev.to ?? '') === (l.to ?? '') && l.at - prev.at < JOIN_MS;
    const color = this.opts.colorOf?.(l);
    const tap = (node: HTMLElement) => { if (this.opts.onName) node.addEventListener('click', () => this.opts.onName!(l)); return node; };
    // 머리: (우리 편) 이름, 내 귓속말은 '→ 받는 친구'
    const head = el('div', { class: 'cl-head' });
    if (l.ch === 'side') head.append(el('span', { class: 'cl-tag' }, '우리 편'));
    if (!mine) {
      const name = tap(el('button', { type: 'button', class: 'cl-name' }, l.name));
      if (color) name.style.color = color;
      head.append(name);
    }
    if (l.ch === 'friend' && mine && l.toName) head.append(el('span', { class: 'cl-to' }, `→ ${l.toName}`));
    let face: HTMLElement | string = '';
    if (!mine) {
      face = tap(el('button', { type: 'button', class: 'cl-face', 'aria-label': l.name, tabindex: '-1' },
        l.lead ? portrait(l.lead, 32) : el('span', { class: 'cl-initial' }, l.name.slice(0, 1))));
      if (color) face.style.setProperty('--c', color);
    }
    const kind = l.ch === 'side' ? ' side' : l.ch === 'friend' ? ' whisper' : '';
    return el('div', { class: `cl${mine ? ' mine' : ''}${join ? ' join' : ''}${kind}` },
      face,
      el('div', { class: 'cl-body' },
        join || !head.childElementCount ? '' : head,
        el('div', { class: 'cl-line' }, el('span', { class: 'cl-bubble cl-text' }, l.text), el('span', { class: 'cl-time' }, hhmm(l.at)))));
  }
}
